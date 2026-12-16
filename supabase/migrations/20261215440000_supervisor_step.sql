-- Supervisor step (spec: Operator experience > "Submit. If the program has a supervisor step, it goes to
-- the supervisor first; otherwise it goes straight to review"; Supervisor tools: "review an operator's
-- draft before it goes to Datafield"). Rod chose option A (Dec 16, 2026):
-- * Tenkara turns the step on per program.
-- * An operator's production log or check-in then waits for the company's supervisor (or owner). They
--   can fix a value with a reason (the usual logged correction), then send it to Tenkara, or return it
--   to the operator with a note; the operator fixes it and sends it back to the supervisor.
-- * Tenkara can't review the run while anything on it is with the supervisor.
-- * Deadlines and late deductions keep using the operator's submit time, so the check never makes a
--   company late, and a supervisor's return is not a correction (only Tenkara's are).
-- Work submitted by a supervisor or owner goes straight to Tenkara.

alter table public.programs add column supervisor_review boolean not null default false;

create type public.supervisor_hold_status as enum ('with_supervisor', 'returned', 'released');

create table public.supervisor_holds (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  kind text not null check (kind in ('production', 'observation')),
  observation_id uuid references public.observations (id) on delete restrict,
  status public.supervisor_hold_status not null default 'with_supervisor',
  submitted_by uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz not null default clock_timestamp(),
  -- The supervisor's latest note (required when returning).
  note text not null default '' check (length(note) <= 2000),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  check ((kind = 'observation') = (observation_id is not null))
);
create unique index supervisor_holds_production on public.supervisor_holds (run_id) where kind = 'production';
create unique index supervisor_holds_observation on public.supervisor_holds (observation_id) where observation_id is not null;
create index supervisor_holds_open on public.supervisor_holds (run_id) where status <> 'released';
create trigger audit_supervisor_holds after insert or update on public.supervisor_holds
  for each row execute function private.audit_row_change();

alter table public.supervisor_holds enable row level security;
create policy supervisor_holds_select on public.supervisor_holds for select to authenticated
  using (private.can_read_run(run_id));
revoke all on public.supervisor_holds from anon, authenticated;
grant select on public.supervisor_holds to authenticated;
grant select (supervisor_review) on public.programs to authenticated;

alter table public.inbox_items drop constraint inbox_items_kind_check;
alter table public.inbox_items add constraint inbox_items_kind_check check (kind in ('order_offered',
  'correction_requested', 'live_photo_requested', 'task_added', 'field_request_answered', 'payment_released',
  'program_closed_early', 'supervisor_check', 'returned_by_supervisor'));

-- Who checks: the company's supervisors and owners.
create function private.is_run_supervisor(p_run uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(private.has_role(private.run_org(p_run), 'supervisor')
               or private.has_role(private.run_org(p_run), 'company_owner'), false);
$$;

-- Hold a submission when the program has the step and the submitter is not a supervisor or owner.
create function private.hold_for_supervisor(p_run uuid, p_kind text, p_observation uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_program uuid;
begin
  select r.program_id into v_program
    from public.runs r join public.programs p on p.id = r.program_id
   where r.id = p_run and p.supervisor_review;
  if v_program is null or auth.uid() is null or private.is_run_supervisor(p_run) then
    return;
  end if;
  insert into public.supervisor_holds (run_id, kind, observation_id, submitted_by)
  values (p_run, p_kind, p_observation, auth.uid())
  on conflict do nothing;
  perform private.inbox_add(private.run_org(p_run), 'supervisor_check', v_program,
    (select code from public.runs where id = p_run), '/runs/' || p_run::text);
end;
$$;

create function private.hold_production() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stage = 'produced' and old.stage = 'committed' then
    perform private.hold_for_supervisor(new.id, 'production', null);
  end if;
  return new;
end;
$$;
create trigger runs_supervisor_hold after update of stage on public.runs
  for each row execute function private.hold_production();

-- A first submission is held; a resubmission after Tenkara asked for a correction is not.
create function private.hold_observation() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status in ('scheduled', 'missed')) then
    perform private.hold_for_supervisor(new.run_id, 'observation', new.id);
  end if;
  return new;
end;
$$;
create trigger observations_supervisor_hold_insert after insert on public.observations
  for each row execute function private.hold_observation();
create trigger observations_supervisor_hold after update of status on public.observations
  for each row execute function private.hold_observation();

-- Tenkara's review waits until everything on the run has been sent by the supervisor.
create function private.reviews_wait_for_supervisor() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.supervisor_holds h where h.run_id = new.run_id and h.status <> 'released') then
    raise exception 'this run is still with the company''s supervisor; review it once it is sent to Tenkara'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger reviews_wait_for_supervisor before insert on public.reviews
  for each row execute function private.reviews_wait_for_supervisor();

create function private.decide_hold(p_hold uuid, p_status public.supervisor_hold_status, p_note text)
  returns public.supervisor_holds
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.supervisor_holds;
begin
  select * into h from public.supervisor_holds where id = p_hold for update;
  if not found or not private.can_read_run(h.run_id) then
    raise exception 'submission not found' using errcode = 'no_data_found';
  end if;
  if not private.is_run_supervisor(h.run_id) then
    raise exception 'only the company''s supervisor or owner checks submissions' using errcode = 'insufficient_privilege';
  end if;
  if h.status <> 'with_supervisor' then
    raise exception 'this submission is % and not waiting for a check', h.status using errcode = 'P0001';
  end if;
  update public.supervisor_holds
     set status = p_status, note = left(btrim(coalesce(p_note, '')), 2000),
         decided_by = auth.uid(), decided_at = clock_timestamp()
   where id = p_hold
  returning * into h;
  return h;
end;
$$;

-- The supervisor sends a checked submission to Tenkara.
create function public.release_to_tenkara(p_hold uuid, p_note text default '') returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.decide_hold(p_hold, 'released', p_note);
end;
$$;

-- The supervisor returns a submission to the operator with what to fix.
create function public.return_to_operator(p_hold uuid, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.supervisor_holds;
begin
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'say what the operator should fix' using errcode = 'check_violation';
  end if;
  h := private.decide_hold(p_hold, 'returned', p_note);
  perform private.inbox_add(private.run_org(h.run_id), 'returned_by_supervisor',
    (select program_id from public.runs where id = h.run_id),
    (select code from public.runs where id = h.run_id), '/runs/' || h.run_id::text);
end;
$$;

-- After fixing, the operator (or anyone recording on the run) sends it back to the supervisor.
create function public.resend_to_supervisor(p_hold uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.supervisor_holds;
begin
  select * into h from public.supervisor_holds where id = p_hold for update;
  if not found or not private.can_record_on_run(h.run_id) then
    raise exception 'submission not found' using errcode = 'no_data_found';
  end if;
  if h.status <> 'returned' then
    raise exception 'only a returned submission is sent back' using errcode = 'P0001';
  end if;
  update public.supervisor_holds
     set status = 'with_supervisor', submitted_by = auth.uid(), submitted_at = clock_timestamp()
   where id = p_hold;
  perform private.inbox_add(private.run_org(h.run_id), 'supervisor_check',
    (select program_id from public.runs where id = h.run_id),
    (select code from public.runs where id = h.run_id), '/runs/' || h.run_id::text);
end;
$$;

-- Tenkara turns the step on or off for a program (it applies to later submissions).
create function public.set_supervisor_review(p_program uuid, p_on boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers set how a program''s work is checked' using errcode = 'insufficient_privilege';
  end if;
  update public.programs set supervisor_review = coalesce(p_on, false) where id = p_program;
  if not found then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function private.is_run_supervisor(uuid), private.hold_for_supervisor(uuid, text, uuid),
  private.hold_production(), private.hold_observation(), private.reviews_wait_for_supervisor(),
  private.decide_hold(uuid, public.supervisor_hold_status, text) from public, anon, authenticated;
revoke all on function public.release_to_tenkara(uuid, text), public.return_to_operator(uuid, text),
  public.resend_to_supervisor(uuid), public.set_supervisor_review(uuid, boolean) from public, anon;
grant execute on function public.release_to_tenkara(uuid, text), public.return_to_operator(uuid, text),
  public.resend_to_supervisor(uuid), public.set_supervisor_review(uuid, boolean) to authenticated;
