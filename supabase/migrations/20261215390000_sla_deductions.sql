-- SLA breaches and suggested deductions (decision 0006 step 6c; Rod, Dec 15: all four breaches;
-- a percentage of the run's rate, capped per run; every value set by Tenkara per agreement; the app
-- suggests, a payment approver decides).
--
-- * Each agreement may carry SLA terms: production due N days after commitment; a percentage of
--   the run's rate per day of late production, per late observation, per missed observation, per
--   correction request and for a run found invalid; and a cap per run. They are written into the
--   agreement text the manufacturer accepts. A blank term suggests nothing: no rate is invented.
-- * Breaches are computed from the records (never typed in): late production, observations
--   submitted after their window or missed (not those made not applicable by an early close), data
--   sent back for correction, and a run found invalid. The suggestion applies the agreement's rates
--   and the cap, less what was already deducted for that run.
-- * A payment approver (two-step sign-in, no review in that assignment) records a deduction with a
--   reason; it reduces what is payable and the manufacturer sees it with the reason. Pay never
--   depends on the experiment's outcome: no breach looks at it.

alter table public.agreements
  add column sla_production_days integer check (sla_production_days between 1 and 365),
  add column sla_late_production_pct numeric check (sla_late_production_pct between 0 and 100),
  add column sla_late_observation_pct numeric check (sla_late_observation_pct between 0 and 100),
  add column sla_missed_observation_pct numeric check (sla_missed_observation_pct between 0 and 100),
  add column sla_correction_pct numeric check (sla_correction_pct between 0 and 100),
  add column sla_invalid_pct numeric check (sla_invalid_pct between 0 and 100),
  add column sla_cap_pct numeric check (sla_cap_pct between 0 and 100),
  add constraint agreements_sla_late_production check (sla_late_production_pct is null or sla_production_days is not null);

-- The SLA paragraph written into the agreement text ('' without terms).
create function private.sla_terms_text(p jsonb) returns text
language sql immutable
set search_path = ''
as $$
  select case when p is null or p = '{}'::jsonb or not exists (
           select 1 from jsonb_each_text(p) e where nullif(btrim(e.value), '') is not null) then ''
    else concat_ws(E'\n', 'Service levels and deductions (a payment approver decides each deduction, with a reason):',
      case when nullif(p ->> 'production_days', '') is not null
           then format('- Production is due within %s days of committing to a run.', p ->> 'production_days') end,
      case when nullif(p ->> 'late_production_pct', '') is not null
           then format('- Late production: up to %s%% of the run''s rate per day late.', p ->> 'late_production_pct') end,
      case when nullif(p ->> 'late_observation_pct', '') is not null
           then format('- An observation submitted after its window: up to %s%% of the run''s rate each.', p ->> 'late_observation_pct') end,
      case when nullif(p ->> 'missed_observation_pct', '') is not null
           then format('- A missed observation: up to %s%% of the run''s rate each.', p ->> 'missed_observation_pct') end,
      case when nullif(p ->> 'correction_pct', '') is not null
           then format('- Data sent back for correction: up to %s%% of the run''s rate each time.', p ->> 'correction_pct') end,
      case when nullif(p ->> 'invalid_pct', '') is not null
           then format('- A run found invalid: up to %s%% of the run''s rate.', p ->> 'invalid_pct') end,
      case when nullif(p ->> 'cap_pct', '') is not null
           then format('- Deductions for one run never exceed %s%% of its rate.', p ->> 'cap_pct') end)
  end;
$$;

create table public.payment_deductions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  run_id uuid not null references public.runs (id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  suggested_minor bigint not null check (suggested_minor >= 0),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  decided_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index payment_deductions_assignment on public.payment_deductions (assignment_id, created_at);
create function private.refuse_deduction_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'a deduction is never changed; record a correction as a new entry' using errcode = 'P0001';
end;
$$;
create trigger payment_deductions_append_only before update or delete on public.payment_deductions
  for each row execute function private.refuse_deduction_change();
create trigger audit_payment_deductions after insert on public.payment_deductions
  for each row execute function private.audit_row_change();
alter table public.payment_deductions enable row level security;
revoke all on public.payment_deductions from anon, authenticated;
grant select on public.payment_deductions to authenticated;
create policy payment_deductions_select on public.payment_deductions for select to authenticated
  using (private.is_datafield_staff() or exists (
    select 1 from public.assignments a where a.id = payment_deductions.assignment_id
       and private.can_see_earnings(a.organization_id)));

-- Breaches per run of an assignment, with the suggested deduction. Staff and those who may see the
-- company's earnings read it.
create function public.sla_breaches(p_assignment uuid)
returns table (run_id uuid, run_code text, breach text, detail integer, rate_pct numeric,
               amount_minor bigint, run_suggested_minor bigint, run_deducted_minor bigint, currency text)
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select asg.* from public.assignments asg
     where asg.id = p_assignment
       and (private.is_datafield_staff() or private.can_see_earnings(asg.organization_id))
  ),
  r as (
    select x.*, ag.sla_production_days, ag.sla_late_production_pct, ag.sla_late_observation_pct,
           ag.sla_missed_observation_pct, ag.sla_correction_pct, ag.sla_invalid_pct, ag.sla_cap_pct
      from public.runs x join a on a.id = x.assignment_id
      join public.agreements ag on ag.id = x.agreement_id
     where x.committed_at is not null and x.rate_minor is not null
  ),
  b as (
    select r.id, r.code, 'late_production'::text as breach,
           ceil(extract(epoch from (coalesce(r.produced_at, now()) - (r.committed_at + make_interval(days => r.sla_production_days)))) / 86400)::integer as detail,
           r.sla_late_production_pct as pct, r.rate_minor, r.currency, r.sla_cap_pct
      from r
     where r.sla_production_days is not null and r.closed_early_at is null
       and coalesce(r.produced_at, now()) > r.committed_at + make_interval(days => r.sla_production_days)
    union all
    select r.id, r.code, 'late_observation', count(*)::integer, r.sla_late_observation_pct, r.rate_minor, r.currency, r.sla_cap_pct
      from r join public.observations o on o.run_id = r.id
     where o.kind = 'scheduled' and o.submitted_at is not null and o.submitted_at > o.window_end
     group by r.id, r.code, r.sla_late_observation_pct, r.rate_minor, r.currency, r.sla_cap_pct
    union all
    select r.id, r.code, 'missed_observation', count(*)::integer, r.sla_missed_observation_pct, r.rate_minor, r.currency, r.sla_cap_pct
      from r join public.observations o on o.run_id = r.id
     where o.kind = 'scheduled' and o.status = 'missed'
     group by r.id, r.code, r.sla_missed_observation_pct, r.rate_minor, r.currency, r.sla_cap_pct
    union all
    select r.id, r.code, 'correction', count(*)::integer, r.sla_correction_pct, r.rate_minor, r.currency, r.sla_cap_pct
      from r join public.reviews rv on rv.run_id = r.id
     where rv.decision = 'needs_correction'
     group by r.id, r.code, r.sla_correction_pct, r.rate_minor, r.currency, r.sla_cap_pct
    union all
    select r.id, r.code, 'invalid', 1, r.sla_invalid_pct, r.rate_minor, r.currency, r.sla_cap_pct
      from r where r.quality_status = 'invalid'
  ),
  priced as (
    select b.*, case when b.pct is null then 0
                     else private.round_half_even(b.rate_minor::numeric * b.pct / 100 * b.detail) end as amount
      from b
  ),
  per_run as (
    select priced.id, sum(priced.amount) as total, max(priced.rate_minor) as rate, max(priced.sla_cap_pct) as cap
      from priced group by priced.id
  )
  select p.id, p.code, p.breach, p.detail, p.pct, p.amount,
         greatest(0, least(pr.total, case when pr.cap is null then pr.total
                                          else private.round_half_even(pr.rate::numeric * pr.cap / 100) end)
                     - coalesce((select sum(d.amount_minor) from public.payment_deductions d where d.run_id = p.id), 0))::bigint,
         coalesce((select sum(d.amount_minor) from public.payment_deductions d where d.run_id = p.id), 0)::bigint,
         p.currency
    from priced p join per_run pr on pr.id = p.id
   order by p.code, p.breach;
$$;

-- A payment approver records a deduction for one run, with a reason the manufacturer sees. It
-- reduces what is payable; it can't exceed the run's rate less earlier deductions.
create function public.record_deduction(p_run uuid, p_amount_minor bigint, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_org uuid;
  v_done bigint;
  v_suggested bigint;
  v_id uuid;
begin
  select * into r from public.runs where id = p_run;
  if not found or r.committed_at is null then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  perform private.require_approver(r.assignment_id);
  perform 1 from public.assignments where id = r.assignment_id for update;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason the manufacturer will see' using errcode = 'check_violation';
  end if;
  select coalesce(sum(amount_minor), 0) into v_done from public.payment_deductions where run_id = p_run;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > r.rate_minor - v_done then
    raise exception 'a deduction is above 0 and at most the run''s rate less earlier deductions (% %)',
      r.rate_minor - v_done, r.currency using errcode = 'check_violation';
  end if;
  select coalesce(max(b.run_suggested_minor), 0) into v_suggested from public.sla_breaches(r.assignment_id) b
   where b.run_id = p_run;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  insert into public.payment_deductions (assignment_id, run_id, amount_minor, currency, suggested_minor, reason, decided_by)
  values (r.assignment_id, p_run, p_amount_minor, r.currency, v_suggested, btrim(p_reason), auth.uid())
  returning id into v_id;
  perform private.ledger_insert(private.ledger_table(r.program_id), r.program_id, r.assignment_id, v_org, r.id,
    'payable', -p_amount_minor, r.currency, 'deduction:' || v_id::text);
  perform private.reconcile_assignment(r.assignment_id);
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
  v_sla jsonb := coalesce(p -> 'sla', '{}');
  v_sla_text text;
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
  v_sla_text := private.sla_terms_text(v_sla);
  if v_sla_text <> '' then
    v_text := v_text || E'\n\n' || v_sla_text;
  end if;
  if coalesce((p ->> 'invoice_required')::boolean, false) then
    v_text := v_text || E'\n\nInvoices: the manufacturer uploads an invoice before each payment is approved.';
  end if;
  if v_program.program_type <> 'real' then
    v_text := 'SYNTHETIC DEMO AGREEMENT. Not a contract. No money is ever paid under it.' || E'\n\n' || v_text;
  end if;

  insert into public.agreements (program_id, organization_id, version, template_id, currency, rate_per_run_minor,
    payment_terms, partial_data_terms, permitted_uses, terms_text, start_date, end_date, runs_assigned,
    deposit_minor, payment_schedule, early_close_terms, payment_due_days, created_by, invoice_required, production_milestone_pct,
    sla_production_days, sla_late_production_pct, sla_late_observation_pct, sla_missed_observation_pct,
    sla_correction_pct, sla_invalid_pct, sla_cap_pct)
  values (p_program, p_org, v_version, p_template, v_currency, v_rate, v_terms,
    coalesce(nullif(btrim(p ->> 'partial_data_terms'), ''), 'pro_rata'), v_uses, v_text,
    nullif(p ->> 'start_date', '')::date, nullif(p ->> 'end_date', '')::date, v_runs, v_deposit,
    coalesce(btrim(p ->> 'payment_schedule'), ''), coalesce(btrim(p ->> 'early_close_terms'), ''),
    nullif(p ->> 'payment_due_days', '')::integer, auth.uid(),
    coalesce((p ->> 'invoice_required')::boolean, false), v_pct,
    nullif(v_sla ->> 'production_days', '')::integer, nullif(v_sla ->> 'late_production_pct', '')::numeric,
    nullif(v_sla ->> 'late_observation_pct', '')::numeric, nullif(v_sla ->> 'missed_observation_pct', '')::numeric,
    nullif(v_sla ->> 'correction_pct', '')::numeric, nullif(v_sla ->> 'invalid_pct', '')::numeric,
    nullif(v_sla ->> 'cap_pct', '')::numeric)
  returning id into v_id;
  return v_id;
end;
$function$;

revoke all on function public.sla_breaches(uuid), public.record_deduction(uuid, bigint, text)
  from public, anon, authenticated;
grant execute on function public.sla_breaches(uuid), public.record_deduction(uuid, bigint, text) to authenticated;
revoke all on function private.sla_terms_text(jsonb), private.refuse_deduction_change() from public, anon, authenticated;
