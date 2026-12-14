-- M6 Runs, samples and operator forms (database part).
-- Spec: "Samples and chain of custody", "Operator experience" (incidents, supervisor tools,
-- saved vs received, shared devices). Exit: QA-006 to QA-009, QA-042, QA-043, QA-048.
--
-- * Scanning the wrong sample is caught before anything is recorded (QA-008): scan_sample takes the
--   sample the task expects, and every observation needs a scan of THAT sample by the person
--   submitting it, so a mismatch can't be submitted even through the API.
-- * A sample can be split into child samples, each with its own ID, schedule and history (QA-009).
-- * A sample that is consumed, destroyed, lost or transferred ends; its later observations become
--   Not applicable, with the reason (QA-048).
-- * Custody events for moves, shipping and receipt; label reprints are logged and need a supervisor.
-- * Incidents: any operator reports one; a safety stop proposes "Aborted for safety".
-- * Supervisors reassign a run to another operator.
-- * Devices report how much unsent work they hold, so supervisors see it before it's lost.

alter type public.custody_kind add value if not exists 'sub_sampled';
alter type public.custody_kind add value if not exists 'shipped';
alter type public.custody_kind add value if not exists 'received';
alter type public.custody_kind add value if not exists 'destroyed';
alter type public.custody_kind add value if not exists 'lost';
alter type public.custody_kind add value if not exists 'transferred';

alter table public.samples
  add column parent_sample_id uuid references public.samples (id) on delete restrict,
  add column status_reason text not null default '',
  add column status_changed_at timestamptz,
  add column labels_printed_at timestamptz;
create index samples_parent on public.samples (parent_sample_id);

alter table public.observations add column status_reason text not null default '';

alter table public.runs add column assigned_to uuid references public.profiles (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function private.is_run_manager(p_run uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(private.has_role(private.run_org(p_run), 'company_owner')
               or private.has_role(private.run_org(p_run), 'supervisor'), false);
$$;

-- Every observation starts with a scan of that sample by the person recording it (QA-008).
create function private.require_recent_scan(p_sample uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.custody_events c
     where c.sample_id = p_sample and c.actor = auth.uid()
       and c.kind in ('labelled', 'scanned') and c.at > now() - interval '24 hours'
  ) then
    raise exception 'scan this sample''s label before recording it' using errcode = 'P0001', hint = 'QA-008';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Scanning (QA-008)
-- ---------------------------------------------------------------------------
drop function public.scan_sample(text, public.scan_method);
create function public.scan_sample(p_code text, p_method public.scan_method, p_expected_sample uuid default null)
returns table (sample_id uuid, run_id uuid, sample_code text, open_observation_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_expected text;
  v_run text;
begin
  select * into s from public.samples where code = upper(btrim(p_code)) for update;
  -- Another organisation's sample looks exactly like an unknown one.
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'no sample with that ID in your work' using errcode = 'no_data_found';
  end if;
  -- The task expects a particular sample: say so before anything is recorded.
  if p_expected_sample is not null and p_expected_sample <> s.id then
    select x.code into v_expected from public.samples x where x.id = p_expected_sample;
    select r.code into v_run from public.runs r where r.id = s.run_id;
    raise exception 'wrong sample: you scanned % (run %), but this task is for %. Nothing was recorded.',
      s.code, v_run, coalesce(v_expected, 'another sample')
      using errcode = 'P0001', hint = 'QA-008';
  end if;
  if s.status in ('consumed', 'destroyed', 'lost', 'transferred') then
    raise exception 'sample % is % and takes no more observations', s.code, s.status
      using errcode = 'P0001', hint = 'QA-048';
  end if;
  if s.status = 'awaiting_label' then
    update public.samples set status = 'active', labelled_at = now() where id = s.id;
    insert into public.custody_events (sample_id, kind, actor, scan_method)
    values (s.id, 'labelled', auth.uid(), p_method);
  else
    insert into public.custody_events (sample_id, kind, actor, scan_method)
    values (s.id, 'scanned', auth.uid(), p_method);
  end if;
  if p_method = 'typed' then
    insert into public.flags (run_id, sample_id, kind, detail, risk_weight)
    values (s.run_id, s.id, 'typed_sample_id', 'Sample ID typed instead of scanned', 1);
  end if;
  return query
    select s.id, s.run_id, s.code,
           (select o.id from public.observations o
             where o.sample_id = s.id and o.kind = 'scheduled'
               and o.status in ('scheduled', 'needs_correction')
               and now() >= o.window_start and now() < o.late_until
             order by o.day_offset limit 1);
end;
$$;

create or replace function public.submit_observation(p_observation uuid, p_request_id uuid,
  p_scan_method public.scan_method, p_values jsonb, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observations;
  v_keys text[];
  v_produced timestamptz;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  select * into o from public.observations where id = p_observation for update;
  if not found or not private.can_record_on_run(o.run_id) then
    raise exception 'observation not found' using errcode = 'no_data_found';
  end if;
  if o.request_id = p_request_id then
    return o.id;
  end if;
  if o.status = 'not_applicable' then
    raise exception 'this observation is not applicable: %', o.status_reason using errcode = 'P0001', hint = 'QA-048';
  end if;
  if o.kind <> 'scheduled' or o.status not in ('scheduled', 'needs_correction') then
    raise exception 'this observation was already submitted' using errcode = 'P0001';
  end if;
  perform private.require_guidelines_ack(o.run_id);
  if p_scan_method is null then
    raise exception 'scan the sample first' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.samples s where s.id = o.sample_id and s.status = 'active') then
    raise exception 'the sample is not active; scan its label first' using errcode = 'P0001';
  end if;
  perform private.require_recent_scan(o.sample_id);
  if now() < o.window_start then
    raise exception 'this observation is not due yet; record an unscheduled observation instead'
      using errcode = 'P0001', hint = 'QA-034';
  end if;
  if now() >= o.late_until then
    raise exception 'the late limit has passed; record an unscheduled observation instead'
      using errcode = 'P0001', hint = 'QA-034';
  end if;
  select variable_keys into v_keys from public.observation_templates where id = o.template_id;
  perform private.record_values(o.run_id,
    array(select v from public.variables v
           where v.protocol_version_id = (select protocol_version_id from public.runs where id = o.run_id)
             and v.key = any (v_keys) order by v.sort_order, v.key),
    p_values, '{}', o.sample_id, o.id);
  select produced_at into v_produced from public.runs where id = o.run_id;
  update public.observations
     set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(), received_at = now(),
         request_id = p_request_id, scan_method = p_scan_method, note = coalesce(btrim(p_note), ''),
         late = now() >= o.window_end,
         actual_day_offset = round((extract(epoch from now() - v_produced) / 86400)::numeric, 3)
   where id = o.id;
  if now() >= o.window_end then
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (o.run_id, o.sample_id, o.id, 'late_submission', format('Day %s submitted late', o.day_offset), 1);
  end if;
  update public.runs set revision = revision + 1,
         quality_status = case when quality_status in ('verified', 'incomplete') then 'pending_review'
                               else quality_status end
   where id = o.run_id;
  return o.id;
end;
$$;

create or replace function public.record_unscheduled_observation(p_sample uuid, p_request_id uuid,
  p_scan_method public.scan_method, p_values jsonb, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_id uuid;
  v_produced timestamptz;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  select * into s from public.samples where id = p_sample;
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'sample not found' using errcode = 'no_data_found';
  end if;
  select id into v_id from public.observations where request_id = p_request_id;
  if found then
    return v_id;
  end if;
  perform private.require_guidelines_ack(s.run_id);
  if s.status <> 'active' or p_scan_method is null then
    raise exception 'scan an active sample first' using errcode = 'P0001';
  end if;
  perform private.require_recent_scan(s.id);
  if jsonb_typeof(coalesce(p_values, 'null')) <> 'object' or p_values = '{}'::jsonb then
    raise exception 'record at least one value' using errcode = 'check_violation';
  end if;
  select produced_at into v_produced from public.runs where id = s.run_id;
  insert into public.observations (run_id, sample_id, kind, status, submitted_at, submitted_by,
                                   received_at, request_id, scan_method, note, actual_day_offset)
  values (s.run_id, s.id, 'unscheduled', 'submitted', now(), auth.uid(), now(), p_request_id,
          p_scan_method, coalesce(btrim(p_note), ''),
          round((extract(epoch from now() - v_produced) / 86400)::numeric, 3))
  returning id into v_id;
  perform private.record_values(s.run_id,
    array(select v from public.variables v
           where v.protocol_version_id = (select protocol_version_id from public.runs where id = s.run_id)
             and v.stage = 'observation' order by v.sort_order, v.key),
    p_values, '{}', s.id, v_id, true);
  update public.runs set revision = revision + 1 where id = s.run_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sample lifecycle and custody (QA-009, QA-048)
-- ---------------------------------------------------------------------------
-- Split a sample into p_count child samples. Each child has its own ID, label, the parent's
-- remaining schedule, and its own history from here on (QA-009).
create function public.sub_sample(p_sample uuid, p_count integer, p_note text) returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_next integer;
  v_child uuid;
  v_ids uuid[] := '{}';
  v_codes text[] := '{}';
  i integer;
begin
  select * into s from public.samples where id = p_sample for update;
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'sample not found' using errcode = 'no_data_found';
  end if;
  if s.status <> 'active' then
    raise exception 'only an active, labelled sample can be split' using errcode = 'P0001';
  end if;
  if p_count is null or p_count < 1 or p_count > 20 then
    raise exception 'split into 1 to 20 child samples' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'say why the sample is split' using errcode = 'check_violation';
  end if;
  -- Serialise splits on the run so sample numbers never collide.
  perform 1 from public.runs where id = s.run_id for update;
  select coalesce(max(sample_number), 0) into v_next from public.samples where run_id = s.run_id;
  if v_next + p_count > 99 then
    raise exception 'a run holds at most 99 samples' using errcode = 'P0001';
  end if;
  for i in 1..p_count loop
    insert into public.samples (run_id, sample_group_id, sample_number, storage_condition, storage_location,
      parent_sample_id)
    values (s.run_id, s.sample_group_id, v_next + i, s.storage_condition, s.storage_location, s.id)
    returning id into v_child;
    v_ids := v_ids || v_child;
    v_codes := v_codes || (select code from public.samples where id = v_child);
    insert into public.custody_events (sample_id, kind, actor, note)
    values (v_child, 'created', auth.uid(), 'Split from ' || s.code || ': ' || btrim(p_note));
    -- The child takes the parent's observations that are still ahead.
    insert into public.observations (run_id, sample_id, template_id, kind, day_offset, window_start,
      window_end, late_until, status)
    select o.run_id, v_child, o.template_id, 'scheduled', o.day_offset, o.window_start, o.window_end,
           o.late_until, 'scheduled'
      from public.observations o
     where o.sample_id = s.id and o.kind = 'scheduled' and o.status = 'scheduled' and o.window_start > now();
  end loop;
  insert into public.custody_events (sample_id, kind, actor, note)
  values (s.id, 'sub_sampled', auth.uid(), 'Split into ' || array_to_string(v_codes, ', ') || ': ' || btrim(p_note));
  update public.runs set revision = revision + 1 where id = s.run_id;
  return v_ids;
end;
$$;

-- End a sample: consumed, destroyed, lost or transferred. Its later observations become Not
-- applicable with the reason; earlier ones keep what was recorded (QA-048).
create function public.end_sample(p_sample uuid, p_status public.sample_status, p_reason text) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_count integer;
begin
  select * into s from public.samples where id = p_sample for update;
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'sample not found' using errcode = 'no_data_found';
  end if;
  if p_status not in ('consumed', 'destroyed', 'lost', 'transferred') then
    raise exception 'a sample ends as consumed, destroyed, lost or transferred' using errcode = 'check_violation';
  end if;
  if s.status in ('consumed', 'destroyed', 'lost', 'transferred') then
    raise exception 'this sample already ended (%)', s.status using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason' using errcode = 'check_violation';
  end if;
  update public.samples
     set status = p_status, status_reason = btrim(p_reason), status_changed_at = now()
   where id = s.id;
  insert into public.custody_events (sample_id, kind, actor, note)
  values (s.id, p_status::text::public.custody_kind, auth.uid(), btrim(p_reason));
  update public.observations
     set status = 'not_applicable',
         status_reason = format('Sample %s %s: %s', s.code, p_status, btrim(p_reason))
   where sample_id = s.id and kind = 'scheduled' and status in ('scheduled', 'needs_correction');
  get diagnostics v_count = row_count;
  insert into public.flags (run_id, sample_id, kind, detail, risk_weight)
  values (s.run_id, s.id, 'sample_ended', format('%s %s: %s', s.code, p_status, btrim(p_reason)), 2);
  update public.runs set revision = revision + 1 where id = s.run_id;
  return v_count;
end;
$$;

-- Moves, shipping and receipt. A move updates where the sample is kept.
create function public.record_custody(p_sample uuid, p_kind public.custody_kind, p_note text,
  p_location text default null) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_id uuid;
begin
  select * into s from public.samples where id = p_sample for update;
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'sample not found' using errcode = 'no_data_found';
  end if;
  if p_kind not in ('moved', 'shipped', 'received') then
    raise exception 'record a move, a shipment or a receipt here' using errcode = 'check_violation';
  end if;
  if p_kind = 'moved' and length(btrim(coalesce(p_location, ''))) = 0 then
    raise exception 'say where the sample is now' using errcode = 'check_violation';
  end if;
  if p_kind = 'moved' then
    update public.samples set storage_location = btrim(p_location) where id = s.id;
  end if;
  insert into public.custody_events (sample_id, kind, actor, note)
  values (s.id, p_kind, auth.uid(),
          concat_ws(' · ', nullif(btrim(coalesce(p_location, '')), ''), nullif(btrim(coalesce(p_note, '')), '')))
  returning id into v_id;
  return v_id;
end;
$$;

-- Labels: the first print is part of logging the run; a reprint needs a supervisor or the owner
-- and is logged on every sample (spec: Fallbacks).
create function public.record_label_print(p_run uuid, p_reason text default null) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reprint boolean;
begin
  if not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  perform 1 from public.runs where id = p_run for update;
  select bool_or(labels_printed_at is not null) into v_reprint from public.samples where run_id = p_run;
  if not coalesce(v_reprint, false) then
    update public.samples set labels_printed_at = now() where run_id = p_run;
    return false;
  end if;
  if not private.is_run_manager(p_run) then
    raise exception 'labels were already printed; ask a supervisor to reprint them' using errcode = 'insufficient_privilege';
  end if;
  insert into public.custody_events (sample_id, kind, actor, note)
  select id, 'label_reprinted', auth.uid(), coalesce(nullif(btrim(p_reason), ''), 'Label reprinted')
    from public.samples where run_id = p_run;
  update public.samples set labels_printed_at = now() where run_id = p_run and labels_printed_at is null;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Incidents and safety
-- ---------------------------------------------------------------------------
create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  request_id uuid not null unique,
  what_happened text not null check (length(btrim(what_happened)) > 0),
  actions_taken text not null default '',
  safety_stop boolean not null default false,
  reported_by uuid not null references public.profiles (id) on delete restrict,
  reported_at timestamptz not null default now()
);
create index incidents_run on public.incidents (run_id);
create trigger incidents_append_only before update or delete on public.incidents
  for each row execute function private.refuse_change();

-- Report an incident on a run. A safety stop proposes "Aborted for safety"; a verified safety abort
-- is paid like any verified run, so stopping is never penalised.
create function public.report_incident(p_run uuid, p_request_id uuid, p_what text, p_actions text,
  p_safety_stop boolean) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  if not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  select id into v_id from public.incidents where request_id = p_request_id;
  if found then
    return v_id;
  end if;
  if length(btrim(coalesce(p_what, ''))) = 0 then
    raise exception 'describe what happened' using errcode = 'check_violation';
  end if;
  insert into public.incidents (run_id, request_id, what_happened, actions_taken, safety_stop, reported_by)
  values (p_run, p_request_id, btrim(p_what), coalesce(btrim(p_actions), ''), coalesce(p_safety_stop, false), auth.uid())
  returning id into v_id;
  insert into public.flags (run_id, kind, detail, risk_weight)
  values (p_run, case when p_safety_stop then 'safety_stop' else 'incident' end, left(btrim(p_what), 200),
          case when p_safety_stop then 5 else 3 end);
  if p_safety_stop then
    update public.runs set proposed_outcome = 'aborted_for_safety', revision = revision + 1 where id = p_run;
  else
    update public.runs set revision = revision + 1 where id = p_run;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Supervisor tools
-- ---------------------------------------------------------------------------
create function public.reassign_run(p_run uuid, p_user uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.run_org(p_run);
begin
  if v_org is null or not private.is_run_manager(p_run) then
    raise exception 'only the company owner or a supervisor reassigns work' using errcode = 'insufficient_privilege';
  end if;
  if p_user is not null and not exists (
    select 1 from public.memberships m
      join public.membership_roles mr on mr.membership_id = m.id
      join public.profiles pr on pr.id = m.user_id
     where m.organization_id = v_org and m.user_id = p_user and m.status = 'active' and pr.is_active
       and mr.role in ('operator', 'supervisor', 'company_owner')) then
    raise exception 'assign the run to an active member of your company' using errcode = 'P0001';
  end if;
  update public.runs set assigned_to = p_user where id = p_run;
end;
$$;

-- ---------------------------------------------------------------------------
-- Unsent work on devices (spec: Saved on the device vs received)
-- ---------------------------------------------------------------------------
create table public.device_backlogs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  device_id text not null check (length(device_id) between 8 and 64),
  device_label text not null default '',
  unsent_count integer not null check (unsent_count >= 0),
  oldest_saved_at timestamptz,
  reported_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

create function public.report_unsent_work(p_device_id text, p_device_label text, p_count integer,
  p_oldest timestamptz) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  insert into public.device_backlogs (user_id, device_id, device_label, unsent_count, oldest_saved_at, reported_at)
  values (auth.uid(), p_device_id, left(coalesce(p_device_label, ''), 120), greatest(coalesce(p_count, 0), 0),
          case when coalesce(p_count, 0) > 0 then p_oldest end, now())
  on conflict (user_id, device_id) do update set
    device_label = excluded.device_label, unsent_count = excluded.unsent_count,
    oldest_saved_at = excluded.oldest_saved_at, reported_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
create trigger audit_incidents after insert on public.incidents
  for each row execute function private.audit_row_change();

alter table public.incidents enable row level security;
alter table public.device_backlogs enable row level security;
revoke all on public.incidents, public.device_backlogs from anon, authenticated;
grant select on public.incidents, public.device_backlogs to authenticated;

create policy incidents_select on public.incidents for select to authenticated
  using (private.can_read_run(run_id));
-- A person's own devices; managers of a company they belong to; Datafield staff.
create policy device_backlogs_select on public.device_backlogs for select to authenticated
  using (user_id = auth.uid() or private.is_datafield_staff() or exists (
    select 1 from public.memberships m
     where m.user_id = device_backlogs.user_id and m.status = 'active'
       and (private.has_role(m.organization_id, 'company_owner') or private.has_role(m.organization_id, 'supervisor'))));

revoke all on function private.is_run_manager(uuid), private.require_recent_scan(uuid),
  public.scan_sample(text, public.scan_method, uuid), public.sub_sample(uuid, integer, text),
  public.end_sample(uuid, public.sample_status, text), public.record_custody(uuid, public.custody_kind, text, text),
  public.record_label_print(uuid, text), public.report_incident(uuid, uuid, text, text, boolean),
  public.reassign_run(uuid, uuid), public.report_unsent_work(text, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.scan_sample(text, public.scan_method, uuid), public.sub_sample(uuid, integer, text),
  public.end_sample(uuid, public.sample_status, text), public.record_custody(uuid, public.custody_kind, text, text),
  public.record_label_print(uuid, text), public.report_incident(uuid, uuid, text, text, boolean),
  public.reassign_run(uuid, uuid), public.report_unsent_work(text, text, integer, timestamptz)
  to authenticated;
