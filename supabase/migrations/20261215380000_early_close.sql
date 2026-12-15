-- Early close (spec: Payments > "Early close: settlement if the program ends early: verified runs at
-- full rate, incomplete runs per partial terms, minus deposit"; EC-36; decision 0006 step 6b, Rod: B).
--
-- A Tenkara admin closes one manufacturer's assignment early, with a close date and a reason:
-- * Rod's rule B: only observations due by the end of the close date (in the company's time zone)
--   count. Later ones that were not submitted become not applicable, so they never count against
--   the manufacturer (pro rata is done over the observations that were due).
-- * Runs not produced yet (planned or committed) are marked closed early: they earn nothing and
--   no longer hold up settlement. Produced runs go on to their review as usual.
-- * Once every run is settled, whatever is earned and not yet payable becomes payable, and the rest
--   of the deposit is offset against it (a deposit above the earnings leaves a balance owed,
--   QA-040). The manufacturer is told in its inbox.
-- * A close date earlier than an already-settled run's observations is refused: its pay is final.

alter table public.assignments
  add column closed_early_on date,
  add column closed_early_at timestamptz,
  add column closed_early_by uuid references public.profiles (id) on delete restrict,
  add column closed_early_reason text check (length(closed_early_reason) <= 1000),
  add constraint assignments_closed_early check (
    (closed_early_at is null) = (closed_early_on is null)
    and (closed_early_at is null) = (closed_early_by is null)
    and (closed_early_at is null) = (closed_early_reason is null));
grant select (closed_early_on, closed_early_at, closed_early_reason) on public.assignments to authenticated;

alter table public.runs add column closed_early_at timestamptz;
grant select (closed_early_at) on public.runs to authenticated;

-- A run closed early never starts again, and stays closed.
create function private.runs_closed_early_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.closed_early_at is not null
     and (new.stage is distinct from old.stage or new.closed_early_at is distinct from old.closed_early_at) then
    raise exception 'this run was closed early with its program' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger runs_closed_early_guard before update on public.runs
  for each row execute function private.runs_closed_early_guard();

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in ('order_offered',
  'correction_requested', 'live_photo_requested', 'task_added', 'field_request_answered', 'payment_released',
  'program_closed_early'));

-- Runs closed early count as settled at completion.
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
                     and x.quality_status not in ('verified', 'incomplete', 'invalid')
                     and x.closed_early_at is null) then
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

CREATE OR REPLACE FUNCTION public.assignment_checklist(p_program uuid)
 RETURNS TABLE(assignment_id uuid, organization_code text, agreement_signed text, guidelines_acknowledged text, equipment_calibrated text, runs_verified text, payment_released text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with a as (
    select asg.*, o.code as org_code, p.program_type
      from public.assignments asg
      join public.organizations o on o.id = asg.organization_id
      join public.programs p on p.id = asg.program_id
     where asg.program_id = p_program
       and (private.is_datafield_staff() or private.is_member_of(asg.organization_id))
  ),
  settled as (
    select a.id,
           exists (select 1 from public.runs r where r.assignment_id = a.id) as has_runs,
           not exists (select 1 from public.runs r where r.assignment_id = a.id
                        and r.quality_status not in ('verified', 'incomplete', 'invalid')
                        and r.closed_early_at is null) as all_settled
      from a
  )
  select a.id, a.org_code,
    -- The latest agreement version is accepted and not withdrawn.
    case when exists (select 1 from public.agreements ag
                        join public.agreement_acceptances acc on acc.agreement_id = ag.id
                       where ag.program_id = a.program_id and ag.organization_id = a.organization_id
                         and ag.withdrawn_at is null
                         and ag.version = (select max(x.version) from public.agreements x
                                            where x.program_id = a.program_id and x.organization_id = a.organization_id
                                              and x.withdrawn_at is null))
         then 'done' else 'missing' end,
    -- Someone in the company has acknowledged the guidelines of the assignment's protocol version.
    case when exists (select 1 from public.guideline_acks g
                        join public.memberships m on m.user_id = g.user_id and m.organization_id = a.organization_id
                                                 and m.status = 'active'
                       where g.protocol_version_id = a.protocol_version_id)
         then 'done' else 'missing' end,
    -- At least one instrument registered, and every active one in calibration today.
    case when exists (select 1 from public.equipment e where e.organization_id = a.organization_id and e.retired_at is null)
          and not exists (select 1 from public.equipment e
                           where e.organization_id = a.organization_id and e.retired_at is null
                             and (e.calibration_valid_until is null or e.calibration_valid_until < current_date))
         then 'done' else 'missing' end,
    case when s.has_runs and s.all_settled then 'done' else 'missing' end,
    -- Real programs only: every run settled, something became payable, and every payment released.
    case when a.program_type <> 'real' then 'not_applicable'
         when s.has_runs and s.all_settled
          and exists (select 1 from public.ledger_entries l where l.assignment_id = a.id and l.kind = 'payable')
          and exists (select 1 from public.payments x where x.assignment_id = a.id)
          and not exists (select 1 from public.payments x where x.assignment_id = a.id
                           and x.status not in ('released', 'confirmed'))
          and public.assignment_outstanding(a.id) = 0
         then 'done' else 'missing' end
    from a join settled s on s.id = a.id
   order by a.org_code;
$function$;

-- Settle a closed-early assignment once every run is settled: what is earned and not yet payable
-- becomes payable, and the rest of the deposit is offset. Safe to call again: it adds only what is
-- still due.
create function private.settle_closed_assignment(p_assignment uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assignments;
  v_table text;
  v_currency text;
  v_payable bigint;
  v_offset bigint;
  v_n integer;
begin
  select * into a from public.assignments where id = p_assignment;
  if a.closed_early_at is null or exists (
       select 1 from public.runs r where r.assignment_id = a.id and r.closed_early_at is null
          and r.quality_status not in ('verified', 'incomplete', 'invalid')) then
    return;
  end if;
  v_table := private.ledger_table(a.program_id);
  select currency into v_currency from public.agreements
   where program_id = a.program_id and organization_id = a.organization_id order by version desc limit 1;
  execute format('select count(*) from public.%I where assignment_id = $1', v_table) into v_n using a.id;
  v_payable := private.ledger_sum(v_table, a.id, array['earned']::public.ledger_kind[])
             + private.ledger_sum(v_table, a.id, array['void']::public.ledger_kind[], 'void:earned:%')
             - (private.ledger_sum(v_table, a.id, array['payable', 'void']::public.ledger_kind[])
                - private.ledger_sum(v_table, a.id, array['void']::public.ledger_kind[], 'void:earned:%')
                - private.ledger_sum(v_table, a.id, array['payable']::public.ledger_kind[], 'payable:deposit:%')
                - private.ledger_sum(v_table, a.id, array['payable']::public.ledger_kind[], 'offset:%'));
  if v_payable > 0 then
    perform private.ledger_insert(v_table, a.program_id, a.id, a.organization_id, null, 'payable', v_payable,
      v_currency, 'payable:assignment:' || a.id::text || ':close:' || v_n::text);
  end if;
  v_offset := private.deposit_remaining(v_table, a.id);
  if v_offset > 0 then
    perform private.ledger_insert(v_table, a.program_id, a.id, a.organization_id, null, 'payable', -v_offset,
      v_currency, 'offset:close:' || a.id::text || ':' || v_n::text);
  end if;
  perform private.reconcile_assignment(a.id);
end;
$$;

-- After any run of a closed-early assignment settles, settle the assignment.
create function private.on_closed_run_settled() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assignment_id is not null
     and exists (select 1 from public.assignments a where a.id = new.assignment_id and a.closed_early_at is not null) then
    perform private.settle_closed_assignment(new.assignment_id);
  end if;
  return null;
end;
$$;
create trigger runs_closed_settle after update of quality_status on public.runs
  for each row execute function private.on_closed_run_settled();

create function public.close_assignment_early(p_assignment uuid, p_close_on date, p_reason text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assignments;
  v_zone text;
  v_cutoff timestamptz;
  v_program text;
  v_runs integer;
  v_cut integer;
begin
  if not private.is_datafield_admin() then
    raise exception 'only Tenkara admins close a program early' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.assignments where id = p_assignment for update;
  if not found then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
  if a.closed_early_at is not null then
    raise exception 'already closed early on %', a.closed_early_on using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason for closing early' using errcode = 'check_violation';
  end if;
  select time_zone into v_zone from public.organizations where id = a.organization_id;
  if p_close_on is null or p_close_on > (now() at time zone v_zone)::date then
    raise exception 'the close date must be today or earlier' using errcode = 'check_violation';
  end if;
  -- Due by the end of the close date, in the company's time zone (Rod: B).
  v_cutoff := ((p_close_on + 1)::timestamp) at time zone v_zone;
  if exists (select 1 from public.observations o join public.runs r on r.id = o.run_id
              where r.assignment_id = a.id and r.quality_status in ('verified', 'incomplete')
                and o.kind = 'scheduled' and o.status in ('scheduled', 'missed') and o.window_end > v_cutoff) then
    raise exception 'a run already settled has observations due after %; choose a later close date', p_close_on
      using errcode = 'P0001';
  end if;

  update public.assignments
     set closed_early_on = p_close_on, closed_early_at = now(), closed_early_by = auth.uid(),
         closed_early_reason = btrim(p_reason)
   where id = a.id;
  update public.observations o set status = 'not_applicable'
    from public.runs r
   where r.id = o.run_id and r.assignment_id = a.id and o.kind = 'scheduled'
     and o.status in ('scheduled', 'missed') and o.window_end > v_cutoff;
  get diagnostics v_cut = row_count;
  update public.runs set closed_early_at = now()
   where assignment_id = a.id and stage <> 'produced' and closed_early_at is null;
  get diagnostics v_runs = row_count;

  select code into v_program from public.programs where id = a.program_id;
  insert into public.inbox_items (organization_id, kind, program_code, ref, link)
  values (a.organization_id, 'program_closed_early', v_program, p_close_on::text, '/company');
  perform private.settle_closed_assignment(a.id);
  return jsonb_build_object('runs_closed', v_runs, 'observations_not_applicable', v_cut);
end;
$$;

revoke all on function public.close_assignment_early(uuid, date, text) from public, anon, authenticated;
grant execute on function public.close_assignment_early(uuid, date, text) to authenticated;
revoke all on function private.settle_closed_assignment(uuid), private.on_closed_run_settled(),
  private.runs_closed_early_guard() from public, anon, authenticated;
