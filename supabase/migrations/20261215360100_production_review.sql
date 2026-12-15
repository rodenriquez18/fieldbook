-- Production review and payment milestones (decision 0006, step 6; Rod Dec 15: A, two fixed points).
--
-- * Agreements can use milestone terms: a percentage of each run's rate (1 to 99, set by Tenkara per
--   agreement) is earned when the run's production is verified, the rest when all its data is
--   verified. Incomplete runs earn their pro-rata amount in total; if that is below what the
--   production milestone already earned, the difference is voided and reconciled (QA-017).
-- * The production review is a review stage of its own: a data reviewer verifies the production log
--   (values, batch sheet, photos) while observations continue. It never sets the outcome, and it
--   never ties pay to the outcome (QA-005): it records only that production is verified.
-- * The percentage is locked onto each run when it is committed, with the rest of its terms.
-- * A run found invalid voids what it earned, including a production milestone.

alter table public.agreements
  add column production_milestone_pct numeric check (production_milestone_pct between 1 and 99),
  add constraint agreements_milestone_pct check ((payment_terms = 'milestones') = (production_milestone_pct is not null));

alter table public.runs
  add column production_milestone_pct numeric,
  add column production_verified_at timestamptz,
  add column production_verified_by uuid references public.profiles (id) on delete restrict,
  add constraint runs_production_verified check ((production_verified_at is null) = (production_verified_by is null)),
  add constraint runs_production_verified_after check (production_verified_at is null or stage = 'produced');
-- Readable like the run's other statuses; the percentage stays with the terms (QA-030).
grant select (production_verified_at, production_verified_by) on public.runs to authenticated;

-- A production review is verified without an outcome; the outcome comes with the final review.
alter table public.reviews drop constraint reviews_check;
alter table public.reviews add constraint reviews_check
  check (decision <> 'verified' or outcome is not null or stage = 'production');

-- The milestone percentage follows the run's agreement and is locked once the run is committed.
create function private.runs_milestone_terms() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.agreement_id is distinct from old.agreement_id then
    new.production_milestone_pct := (select production_milestone_pct from public.agreements where id = new.agreement_id);
  elsif new.production_milestone_pct is distinct from old.production_milestone_pct and old.committed_at is not null then
    raise exception 'locked terms: change them through a run-level amendment' using errcode = 'P0001', hint = 'QA-054';
  end if;
  return new;
end;
$$;
create trigger runs_milestone_terms before update on public.runs
  for each row execute function private.runs_milestone_terms();

-- Earn one milestone of a run on milestone terms: 'production' (the agreed percentage, once) or
-- 'final' (the run's whole amount less what it already earned; a negative difference is voided).
create function private.record_milestone(p_run uuid, p_point text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_org uuid;
  v_table text;
  v_net bigint;
  v_n integer;
  v_target bigint;
  v_delta bigint;
  v_terms text;
  v_done integer;
  v_total integer;
  v_offset bigint;
begin
  select * into r from public.runs where id = p_run;
  if r.committed_at is null or r.payment_terms <> 'milestones' or r.production_milestone_pct is null then
    return;
  end if;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  if private.amendment_pending(r.program_id, v_org) then
    return;
  end if;
  v_table := private.ledger_table(r.program_id);
  execute format('select coalesce(sum(amount_minor), 0), count(*) from public.%I
                   where run_id = $1 and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))', v_table)
    into v_net, v_n using r.id;
  if p_point = 'production' then
    if v_n > 0 or r.production_verified_at is null or r.quality_status = 'invalid' then
      return;  -- earned (or voided) before: the production milestone is paid once
    end if;
    v_target := private.round_half_even(r.rate_minor::numeric * r.production_milestone_pct / 100);
  elsif r.quality_status = 'verified' then
    v_target := r.rate_minor;
  elsif r.quality_status = 'incomplete' then
    select partial_data_terms into v_terms from public.agreements where id = r.agreement_id;
    select count(*) filter (where o.status = 'verified'), count(*) filter (where o.status <> 'not_applicable')
      into v_done, v_total
      from public.observations o where o.run_id = r.id and o.kind = 'scheduled';
    v_target := case when coalesce(v_terms, 'pro_rata') in ('pro_rata', 'pro rata') and v_total > 0
                     then private.round_half_even(r.rate_minor::numeric * v_done / v_total) else 0 end;
  else
    return;
  end if;
  v_delta := v_target - v_net;
  if v_delta > 0 then
    perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'earned', v_delta, r.currency,
      'earned:' || r.id::text || ':' || p_point || ':' || v_n::text);
    if private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', v_delta, r.currency,
         'payable:' || r.id::text || ':' || p_point || ':' || v_n::text) then
      v_offset := least(v_delta, private.deposit_remaining(v_table, r.assignment_id));
      if v_offset > 0 then
        perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', -v_offset, r.currency,
          'offset:' || r.id::text || ':' || p_point || ':' || v_n::text);
      end if;
    end if;
  elsif v_delta < 0 then
    perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'void', v_delta, r.currency,
      'void:earned:' || r.id::text || ':adj:' || v_n::text);
    perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'void', v_delta, r.currency,
      'void:payable:' || r.id::text || ':adj:' || v_n::text);
  end if;
  perform private.reconcile_assignment(r.assignment_id);
end;
$$;

CREATE OR REPLACE FUNCTION private.record_earning(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.runs;
  v_org uuid;
  v_table text;
  v_amount bigint;
  v_done integer;
  v_total integer;
  v_terms text;
  v_n integer;
  v_net bigint;
  v_payable bigint;
  v_offset bigint;
begin
  select * into r from public.runs where id = p_run;
  if r.committed_at is null or r.quality_status not in ('verified', 'incomplete') then
    return;
  end if;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  if private.amendment_pending(r.program_id, v_org) then
    return;
  end if;
  v_table := private.ledger_table(r.program_id);
  -- Milestone terms: the rest of the run's amount at final verification (decision 0006).
  if r.payment_terms = 'milestones' then
    perform private.record_milestone(p_run, 'final');
    return;
  end if;
  -- Already earning (not voided since)?
  execute format('select coalesce(sum(amount_minor), 0), count(*) filter (where kind = ''earned'') from public.%I
                   where run_id = $1 and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))', v_table)
    into v_net, v_n using r.id;
  if v_net > 0 then
    return;
  end if;
  if r.quality_status = 'verified' then
    v_amount := r.rate_minor;
  else
    select partial_data_terms into v_terms from public.agreements where id = r.agreement_id;
    select count(*) filter (where o.status = 'verified'), count(*) filter (where o.status <> 'not_applicable')
      into v_done, v_total
      from public.observations o where o.run_id = r.id and o.kind = 'scheduled';
    v_amount := case when coalesce(v_terms, 'pro_rata') in ('pro_rata', 'pro rata') and v_total > 0
                     then private.round_half_even(r.rate_minor::numeric * v_done / v_total) else 0 end;
  end if;
  if v_amount <= 0 then
    return;
  end if;
  perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'earned', v_amount, r.currency,
    'earned:' || r.id::text || case when v_n = 0 then '' else ':' || v_n::text end);

  if r.payment_terms = 'per_verified_run' then
    if private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', v_amount, r.currency,
         'payable:' || r.id::text || case when v_n = 0 then '' else ':' || v_n::text end) then
      v_offset := least(v_amount, private.deposit_remaining(v_table, r.assignment_id));
      if v_offset > 0 then
        perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', -v_offset, r.currency,
          'offset:' || r.id::text || ':' || v_n::text);
      end if;
    end if;
  elsif not exists (select 1 from public.runs x where x.assignment_id = r.assignment_id
                     and x.quality_status not in ('verified', 'incomplete', 'invalid')) then
    -- At completion: the earned total, less what was already made payable, less the whole remaining deposit.
    v_payable := private.ledger_sum(v_table, r.assignment_id, array['earned']::public.ledger_kind[])
               + private.ledger_sum(v_table, r.assignment_id, array['void']::public.ledger_kind[], 'void:earned:%')
               - (private.ledger_sum(v_table, r.assignment_id, array['payable', 'void']::public.ledger_kind[])
                  - private.ledger_sum(v_table, r.assignment_id, array['void']::public.ledger_kind[], 'void:earned:%')
                  - private.ledger_sum(v_table, r.assignment_id, array['payable']::public.ledger_kind[], 'payable:deposit:%')
                  - private.ledger_sum(v_table, r.assignment_id, array['payable']::public.ledger_kind[], 'offset:%'));
    if v_payable <> 0 then
      perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, null, 'payable', v_payable, r.currency,
        'payable:assignment:' || r.assignment_id::text || ':' || r.id::text || ':' || v_n::text);
    end if;
    v_offset := private.deposit_remaining(v_table, r.assignment_id);
    if v_offset > 0 then
      perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, null, 'payable', -v_offset, r.currency,
        'offset:completion:' || r.assignment_id::text || ':' || r.id::text || ':' || v_n::text);
    end if;
  end if;
  perform private.reconcile_assignment(r.assignment_id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.on_run_unverified()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_table text;
  v_org uuid;
  v_net bigint;
  v_pay bigint;
  v_n integer;
begin
  -- Leaving verified or incomplete voids the run's earnings; so does becoming invalid, which now
  -- also covers a production milestone earned before the final review.
  if not ((old.quality_status in ('verified', 'incomplete') and new.quality_status not in ('verified', 'incomplete'))
          or (new.quality_status = 'invalid' and old.quality_status <> 'invalid')) then
    return null;
  end if;
  v_table := private.ledger_table(new.program_id);
  select organization_id into v_org from public.assignments where id = new.assignment_id;
  execute format('select coalesce(sum(amount_minor), 0), count(*) filter (where kind = ''void'') from public.%I
                   where run_id = $1 and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))', v_table)
    into v_net, v_n using new.id;
  if v_net <= 0 then
    return null;
  end if;
  perform private.ledger_insert(v_table, new.program_id, new.assignment_id, v_org, new.id, 'void', -v_net, new.currency,
    'void:earned:' || new.id::text || ':' || v_n::text);
  -- Its payable share, if already payable (per run, or within a completion payment).
  execute format('select count(*) from public.%I where assignment_id = $1 and kind = ''payable''
                   and (idempotency_key like ''payable:'' || $2 || ''%%'' or idempotency_key like ''payable:assignment:%%'')', v_table)
    into v_pay using new.assignment_id, new.id::text;
  if v_pay > 0 then
    perform private.ledger_insert(v_table, new.program_id, new.assignment_id, v_org, new.id, 'void', -v_net, new.currency,
      'void:payable:' || new.id::text || ':' || v_n::text);
  end if;
  perform private.reconcile_assignment(new.assignment_id);
  return null;
end;
$function$;

-- A data reviewer verifies a run's production (values, batch sheet, photos) before the observations
-- finish. Only a pending run whose production is not yet verified, on the revision the reviewer saw.
create function public.review_production(p_run uuid, p_revision integer, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_id uuid;
begin
  if not (private.is_datafield_role('data_reviewer') or private.is_datafield_role('admin')) then
    raise exception 'only data reviewers review production' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.stage <> 'produced' then
    raise exception 'production is not logged yet' using errcode = 'P0001';
  end if;
  if r.production_verified_at is not null then
    raise exception 'production is already verified' using errcode = 'P0001';
  end if;
  if r.revision <> p_revision or r.quality_status <> 'pending_review' or r.expert_status = 'pending' then
    raise exception 'the record changed or was already reviewed; reload it' using errcode = 'P0001', hint = 'QA-015';
  end if;
  insert into public.reviews (run_id, stage, decision, revision, note, reviewer)
  values (p_run, 'production', 'verified', p_revision, coalesce(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  update public.runs set production_verified_at = now(), production_verified_by = auth.uid() where id = p_run;
  perform private.record_milestone(p_run, 'production');
  return v_id;
end;
$$;

CREATE OR REPLACE FUNCTION public.generate_agreement(p_program uuid, p_org uuid, p_template uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_program public.programs;
  v_org public.organizations;
  v_body text;
  v_version integer;
  v_uses text[];
  v_currency text := upper(btrim(p ->> 'currency'));
  v_rate bigint := (p ->> 'rate_per_run_minor')::bigint;
  v_terms public.payment_terms := coalesce(p ->> 'payment_terms', 'at_completion')::public.payment_terms;
  v_runs integer := nullif(p ->> 'runs_assigned', '')::integer;
  v_deposit bigint := coalesce(nullif(p ->> 'deposit_minor', '')::bigint, 0);
  v_pct numeric := nullif(p ->> 'production_milestone_pct', '')::numeric;
  v_text text;
  v_id uuid;
begin
  if not private.is_datafield_admin() then
    raise exception 'only Tenkara admins generate agreements' using errcode = 'insufficient_privilege';
  end if;
  select * into v_program from public.programs where id = p_program;
  select * into v_org from public.organizations where id = p_org and kind = 'manufacturer';
  select body into v_body from public.agreement_templates where id = p_template;
  if v_program.id is null or v_org.id is null or v_body is null then
    raise exception 'program, manufacturer or template not found' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.agreements ag
              where ag.program_id = p_program and ag.organization_id = p_org and ag.withdrawn_at is null
                and not exists (select 1 from public.agreement_acceptances acc where acc.agreement_id = ag.id)) then
    raise exception 'a version is already waiting for acceptance; withdraw it first' using errcode = 'P0001';
  end if;
  v_uses := array(select distinct u from jsonb_array_elements_text(coalesce(p -> 'permitted_uses', '[]')) u order by u);
  select coalesce(max(version), 0) + 1 into v_version
    from public.agreements where program_id = p_program and organization_id = p_org;

  v_text := v_body;
  v_text := replace(v_text, '{{datafield_entity}}', 'Tenkara entity (to be confirmed)');
  v_text := replace(v_text, '{{manufacturer_name}}', v_org.name);
  v_text := replace(v_text, '{{program_code}}', v_program.code);
  v_text := replace(v_text, '{{program_name}}', v_program.name);
  v_text := replace(v_text, '{{version}}', v_version::text);
  v_text := replace(v_text, '{{start_date}}', coalesce(p ->> 'start_date', 'to be agreed'));
  v_text := replace(v_text, '{{end_date}}', coalesce(p ->> 'end_date', 'to be agreed'));
  v_text := replace(v_text, '{{runs_assigned}}', coalesce(v_runs::text, 'as allocated'));
  v_text := replace(v_text, '{{rate}}', private.money_text(v_rate, v_currency));
  v_text := replace(v_text, '{{deposit}}', private.money_text(v_deposit, v_currency));
  if (v_terms = 'milestones') <> (v_pct is not null) then
    raise exception 'milestone terms need the production percentage (1 to 99), and only they take one'
      using errcode = 'check_violation';
  end if;
  v_text := replace(v_text, '{{payment_terms}}', case v_terms
    when 'per_verified_run' then 'paid per verified run'
    when 'milestones' then format('paid per run in two milestones: %s%% of the run''s rate when its production is verified, the rest when all its data is verified', v_pct)
    else 'paid when every assigned run is settled' end);
  v_text := replace(v_text, '{{payment_schedule}}', coalesce(nullif(btrim(p ->> 'payment_schedule'), ''), 'as above'));
  v_text := replace(v_text, '{{partial_data_terms}}', coalesce(nullif(btrim(p ->> 'partial_data_terms'), ''), 'pro rata'));
  v_text := replace(v_text, '{{early_close_terms}}', coalesce(nullif(btrim(p ->> 'early_close_terms'), ''), 'to be agreed'));
  v_text := replace(v_text, '{{payment_due_days}}', coalesce(nullif(p ->> 'payment_due_days', ''), 'to be agreed'));
  v_text := replace(v_text, '{{permitted_uses}}', (
    select string_agg(initcap(replace(u, '_', ' ')) || ': ' ||
                      case when u = any (v_uses) then 'allowed' else 'not allowed' end, E'\n')
      from unnest(array['ai_training', 'evaluation', 'redistribution', 'publication', 'sublicensing']) u));
  if coalesce((p ->> 'invoice_required')::boolean, false) then
    v_text := v_text || E'\n\nInvoices: the manufacturer uploads an invoice before each payment is approved.';
  end if;
  if v_program.program_type <> 'real' then
    v_text := 'SYNTHETIC DEMO AGREEMENT. Not a contract. No money is ever paid under it.' || E'\n\n' || v_text;
  end if;

  insert into public.agreements (program_id, organization_id, version, template_id, currency, rate_per_run_minor,
    payment_terms, partial_data_terms, permitted_uses, terms_text, start_date, end_date, runs_assigned,
    deposit_minor, payment_schedule, early_close_terms, payment_due_days, created_by, invoice_required, production_milestone_pct)
  values (p_program, p_org, v_version, p_template, v_currency, v_rate, v_terms,
    coalesce(nullif(btrim(p ->> 'partial_data_terms'), ''), 'pro_rata'), v_uses, v_text,
    nullif(p ->> 'start_date', '')::date, nullif(p ->> 'end_date', '')::date, v_runs, v_deposit,
    coalesce(btrim(p ->> 'payment_schedule'), ''), coalesce(btrim(p ->> 'early_close_terms'), ''),
    nullif(p ->> 'payment_due_days', '')::integer, auth.uid(),
    coalesce((p ->> 'invoice_required')::boolean, false), v_pct)
  returning id into v_id;
  return v_id;
end;
$function$;

revoke all on function public.review_production(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.review_production(uuid, integer, text) to authenticated;
revoke all on function private.record_milestone(uuid, text), private.runs_milestone_terms()
  from public, anon, authenticated;
