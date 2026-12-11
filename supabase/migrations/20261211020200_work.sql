-- M3.3 Runs, samples, custody, observations, measurements, deviations, flags.
-- Spec: "Statuses"; "Samples and chain of custody"; "Operator experience"; "Measurements";
-- "Review" stage 1 (automated flags); "Payments" > rates locked per run.
-- QA-006 (actual kept, deviation flagged), QA-007 (out of range kept with note and flag),
-- QA-034 (late observation kept as unscheduled), QA-041/QA-054 (terms locked at commitment).
--
-- Every write goes through a security-definer function below that checks who may do it and
-- keeps the run's state consistent. The tables are read-only through the API.
--
-- * Sample codes FB-{program}-R{run}-S{sample} are generated here, unique and never reused:
--   samples can't be deleted and their code can't change.
-- * Outcome, data quality and expert status are separate columns (spec: Statuses).
-- * Values outside hard limits are refused as impossible; values outside the expected range are
--   kept with a note and flagged; actuals outside tolerance are kept with a deviation note.
-- * Every submission carries a request id, so a retry never creates a duplicate.

create type public.run_stage as enum ('planned', 'committed', 'produced');
create type public.data_quality as enum
  ('draft', 'pending_review', 'needs_correction', 'verified', 'incomplete', 'invalid');
create type public.run_outcome as enum
  ('successful', 'partially_successful', 'failed', 'aborted_for_safety', 'inconclusive');
create type public.expert_status as enum ('not_required', 'pending', 'verified');
create type public.sample_status as enum
  ('awaiting_label', 'active', 'consumed', 'destroyed', 'lost', 'transferred');
create type public.custody_kind as enum
  ('created', 'labelled', 'scanned', 'moved', 'label_reprinted', 'consumed', 'disposed');
create type public.scan_method as enum ('camera', 'typed');
create type public.observation_kind as enum ('scheduled', 'unscheduled');
create type public.observation_status as enum
  ('scheduled', 'submitted', 'needs_correction', 'verified', 'missed', 'not_applicable');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  protocol_version_id uuid not null references public.protocol_versions (id) on delete restrict,
  design_condition_id uuid not null references public.design_conditions (id) on delete restrict,
  -- Null while the planned run isn't allocated to a manufacturer.
  assignment_id uuid references public.assignments (id) on delete restrict,
  run_number integer not null check (run_number between 1 and 999),
  code text generated always as ('R' || lpad(run_number::text, 3, '0')) stored,
  stage public.run_stage not null default 'planned',
  -- Locked at commitment (QA-041, QA-054).
  committed_at timestamptz,
  committed_by uuid references public.profiles (id) on delete set null,
  agreement_id uuid references public.agreements (id) on delete restrict,
  terms_version integer,
  rate_minor bigint,
  currency text,
  payment_terms public.payment_terms,
  -- Production
  produced_at timestamptz,
  production_logged_by uuid references public.profiles (id) on delete set null,
  production_received_at timestamptz,
  production_request_id uuid unique,
  -- Statuses (spec: Statuses)
  quality_status public.data_quality not null default 'draft',
  proposed_outcome public.run_outcome,
  outcome public.run_outcome,
  expert_status public.expert_status not null default 'not_required',
  -- Bumped on every change a reviewer must see; reviews name the revision they judged.
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  unique (program_id, run_number),
  check ((stage = 'planned') = (committed_at is null)),
  check (committed_at is null or (agreement_id is not null and rate_minor is not null
                                  and currency is not null and payment_terms is not null
                                  and terms_version is not null)),
  check ((stage = 'produced') = (produced_at is not null)),
  check (stage = 'planned' or assignment_id is not null)
);

create table public.samples (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_group_id uuid not null references public.sample_groups (id) on delete restrict,
  sample_number integer not null check (sample_number between 1 and 99),
  -- Set by the server (trigger below); unique and never reused.
  code text not null unique,
  status public.sample_status not null default 'awaiting_label',
  storage_condition text not null default '',
  storage_location text not null default '',
  labelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (run_id, sample_number),
  check ((status = 'awaiting_label') = (labelled_at is null))
);

create table public.custody_events (
  id uuid primary key default gen_random_uuid(),
  sample_id uuid not null references public.samples (id) on delete restrict,
  kind public.custody_kind not null,
  actor uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  scan_method public.scan_method,
  note text not null default ''
);

create table public.observations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid not null references public.samples (id) on delete restrict,
  template_id uuid references public.observation_templates (id) on delete restrict,
  kind public.observation_kind not null,
  -- Scheduled: planned day and window, computed in the manufacturer's time zone, stored in UTC.
  day_offset integer,
  window_start timestamptz,
  window_end timestamptz,
  late_until timestamptz,
  status public.observation_status not null default 'scheduled',
  submitted_at timestamptz,
  submitted_by uuid references public.profiles (id) on delete set null,
  -- Server receipt time: set by the database, never by the device.
  received_at timestamptz,
  -- True day offset from production, in days (unscheduled and late observations keep it).
  actual_day_offset numeric(8, 3),
  late boolean not null default false,
  scan_method public.scan_method,
  request_id uuid unique,
  note text not null default '',
  created_at timestamptz not null default now(),
  check ((kind = 'scheduled') = (template_id is not null)),
  check (kind = 'unscheduled' or (day_offset is not null and window_start is not null
                                   and window_end is not null and late_until is not null)),
  check (kind = 'scheduled' or status in ('submitted', 'needs_correction', 'verified')),
  check ((status in ('scheduled', 'missed', 'not_applicable')) = (submitted_at is null))
);
-- An unscheduled observation never takes a scheduled slot (QA-034).
create unique index observations_one_per_slot on public.observations (sample_id, template_id)
  where kind = 'scheduled';

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid references public.samples (id) on delete restrict,
  observation_id uuid references public.observations (id) on delete restrict,
  variable_id uuid not null references public.variables (id) on delete restrict,
  stage public.record_stage not null,
  target_value numeric,
  value_number numeric,
  value_boolean boolean,
  value_text text,
  unit text,
  out_of_expected_range boolean not null default false,
  outside_tolerance boolean not null default false,
  note text not null default '',
  source text not null default 'manual' check (source in ('manual', 'instrument_file', 'photo_derived')),
  recorded_by uuid references public.profiles (id) on delete set null,
  received_at timestamptz not null default now(),
  check (num_nonnulls(value_number, value_boolean, value_text) = 1),
  check (not (out_of_expected_range or outside_tolerance) or length(btrim(note)) > 0)
);

create table public.deviations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  measurement_id uuid not null unique references public.measurements (id) on delete restrict,
  variable_id uuid not null references public.variables (id) on delete restrict,
  target_value numeric not null,
  actual_value numeric not null,
  tolerance numeric not null,
  note text not null check (length(btrim(note)) > 0),
  -- A designer may mark a deviation protocol-breaking, which makes the run Invalid for the design.
  protocol_breaking boolean not null default false,
  created_at timestamptz not null default now()
);

-- Stage 1 automated checks: flags with a risk weight (spec: Review, stage 1).
create table public.flags (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid references public.samples (id) on delete restrict,
  observation_id uuid references public.observations (id) on delete restrict,
  measurement_id uuid references public.measurements (id) on delete restrict,
  kind text not null check (kind ~ '^[a-z_]+$'),
  detail text not null default '',
  risk_weight integer not null default 1 check (risk_weight between 0 and 10),
  created_at timestamptz not null default now()
);

create index runs_assignment on public.runs (assignment_id);
create index samples_run on public.samples (run_id);
create index custody_events_sample on public.custody_events (sample_id);
create index observations_sample on public.observations (sample_id);
create index observations_run on public.observations (run_id);
create index measurements_run on public.measurements (run_id);
create index measurements_observation on public.measurements (observation_id);
create index flags_run on public.flags (run_id);

-- ---------------------------------------------------------------------------
-- Integrity
-- ---------------------------------------------------------------------------

-- The run's condition belongs to its protocol version, which belongs to its program.
create function private.check_run_design() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.design_conditions dc
    join public.protocol_versions pv on pv.id = dc.protocol_version_id
    where dc.id = new.design_condition_id and pv.id = new.protocol_version_id
      and pv.program_id = new.program_id
  ) then
    raise exception 'design condition does not belong to the run''s protocol version'
      using errcode = 'check_violation';
  end if;
  if new.assignment_id is not null and not exists (
    select 1 from public.assignments a where a.id = new.assignment_id and a.program_id = new.program_id
  ) then
    raise exception 'assignment belongs to another program' using errcode = 'check_violation';
  end if;
  -- Locked terms never change once committed (QA-041, QA-054).
  if tg_op = 'UPDATE' and old.committed_at is not null and (
       new.agreement_id is distinct from old.agreement_id
       or new.rate_minor is distinct from old.rate_minor
       or new.currency is distinct from old.currency
       or new.payment_terms is distinct from old.payment_terms
       or new.terms_version is distinct from old.terms_version
       or new.committed_at is distinct from old.committed_at
       or new.assignment_id is distinct from old.assignment_id) then
    raise exception 'a committed run keeps its locked terms; a run-level amendment is required'
      using errcode = 'P0001', hint = 'QA-054';
  end if;
  return new;
end;
$$;
create trigger runs_design before insert or update on public.runs
  for each row execute function private.check_run_design();

-- Sample codes are generated by the server and never change (spec: Sample ID format).
create function private.set_sample_code() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.code is distinct from old.code or new.run_id is distinct from old.run_id
       or new.sample_number is distinct from old.sample_number then
      raise exception 'sample codes never change' using errcode = 'P0001';
    end if;
    return new;
  end if;
  select 'FB-' || p.code || '-' || r.code || '-S' || lpad(new.sample_number::text, 2, '0')
    into new.code
    from public.runs r join public.programs p on p.id = r.program_id
   where r.id = new.run_id;
  return new;
end;
$$;
create trigger samples_code before insert or update on public.samples
  for each row execute function private.set_sample_code();

create trigger samples_never_deleted before delete on public.samples
  for each row execute function private.refuse_change();
create trigger custody_events_append_only before update or delete on public.custody_events
  for each row execute function private.refuse_change();
create trigger flags_append_only before update or delete on public.flags
  for each row execute function private.refuse_change();
-- A recorded value is never overwritten; corrections are new revisions (M10).
create trigger measurements_append_only before update or delete on public.measurements
  for each row execute function private.refuse_change();
create trigger deviations_no_delete before delete on public.deviations
  for each row execute function private.refuse_change();

-- Every measurement references a variable from the run's own protocol version.
create function private.check_measurement_variable() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.runs r join public.variables v on v.protocol_version_id = r.protocol_version_id
    where r.id = new.run_id and v.id = new.variable_id
  ) then
    raise exception 'measurement variable is not in the run''s protocol version'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger measurements_variable before insert on public.measurements
  for each row execute function private.check_measurement_variable();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

-- The manufacturer organisation a run is allocated to (null while unallocated).
create function private.run_org(p_run uuid) returns uuid
language sql stable
security definer
set search_path = ''
as $$
  select a.organization_id from public.runs r join public.assignments a on a.id = r.assignment_id
  where r.id = p_run;
$$;

create function private.can_read_run(p_run uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select private.is_datafield_staff() or coalesce(private.is_member_of(private.run_org(p_run)), false);
$$;

-- Manufacturer roles that record work on a run.
create function private.can_record_on_run(p_run uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(private.has_role(private.run_org(p_run), 'operator')
               or private.has_role(private.run_org(p_run), 'supervisor')
               or private.has_role(private.run_org(p_run), 'company_owner'), false);
$$;

-- ---------------------------------------------------------------------------
-- Value checks (spec: Validation, REQ-01)
-- ---------------------------------------------------------------------------

-- Parse one entered value for a variable. Malformed or physically impossible values raise;
-- returns the typed value and whether it is outside the expected range.
create function private.parse_value(p_var public.variables, p_entry jsonb,
  out v_number numeric, out v_boolean boolean, out v_text text, out out_of_range boolean)
language plpgsql
immutable
set search_path = ''
as $$
declare
  raw jsonb := p_entry -> 'value';
begin
  out_of_range := false;
  if raw is null or jsonb_typeof(raw) = 'null' then
    raise exception 'a value is required for %', p_var.name using errcode = 'check_violation';
  end if;
  case p_var.data_type
    when 'number', 'integer' then
      if jsonb_typeof(raw) <> 'number' then
        raise exception '% must be a number', p_var.name using errcode = 'check_violation';
      end if;
      v_number := raw::numeric;
      if p_var.data_type = 'integer' and v_number <> trunc(v_number) then
        raise exception '% must be a whole number', p_var.name using errcode = 'check_violation';
      end if;
      if (p_var.hard_min is not null and v_number < p_var.hard_min)
         or (p_var.hard_max is not null and v_number > p_var.hard_max) then
        raise exception '% of % % is physically impossible', p_var.name, v_number, coalesce(p_var.unit, '')
          using errcode = 'check_violation';
      end if;
      out_of_range := (p_var.expected_min is not null and v_number < p_var.expected_min)
                   or (p_var.expected_max is not null and v_number > p_var.expected_max);
    when 'boolean' then
      if jsonb_typeof(raw) <> 'boolean' then
        raise exception '% must be yes or no', p_var.name using errcode = 'check_violation';
      end if;
      v_boolean := raw::boolean;
    when 'single_choice' then
      if jsonb_typeof(raw) <> 'string' or not (raw #>> '{}' = any (coalesce(p_var.choices, '{}'))) then
        raise exception '% must be one of the listed choices', p_var.name using errcode = 'check_violation';
      end if;
      v_text := raw #>> '{}';
    when 'text' then
      if jsonb_typeof(raw) <> 'string' then
        raise exception '% must be text', p_var.name using errcode = 'check_violation';
      end if;
      v_text := raw #>> '{}';
    else
      raise exception '% is captured as evidence, not typed', p_var.name using errcode = 'check_violation';
  end case;
end;
$$;

-- Store one measurement with its flags and, for actuals outside tolerance, its deviation.
create function private.record_measurement(p_run uuid, p_var public.variables, p_entry jsonb,
  p_target numeric, p_sample uuid, p_observation uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_note text := btrim(coalesce(p_entry ->> 'note', ''));
  v_outside boolean := false;
  v_id uuid;
begin
  select * into v from private.parse_value(p_var, p_entry);
  if p_target is not null and p_var.tolerance is not null and v.v_number is not null then
    v_outside := abs(v.v_number - p_target) > p_var.tolerance;
  end if;
  if (v.out_of_range or v_outside) and v_note = '' then
    raise exception '% needs a short note: %', p_var.name,
      case when v_outside then 'the actual differs from the target' else 'the value is outside the expected range' end
      using errcode = 'check_violation', hint = case when v_outside then 'QA-006' else 'QA-007' end;
  end if;
  insert into public.measurements (run_id, sample_id, observation_id, variable_id, stage, target_value,
    value_number, value_boolean, value_text, unit, out_of_expected_range, outside_tolerance, note, recorded_by)
  values (p_run, p_sample, p_observation, p_var.id, p_var.stage, p_target,
    v.v_number, v.v_boolean, v.v_text, p_var.unit, v.out_of_range, v_outside, v_note, auth.uid())
  returning id into v_id;
  if v_outside then
    insert into public.deviations (run_id, measurement_id, variable_id, target_value, actual_value, tolerance, note)
    values (p_run, v_id, p_var.id, p_target, v.v_number, p_var.tolerance, v_note);
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, v_id, 'deviation_beyond_tolerance',
            format('%s: target %s, actual %s %s', p_var.name, p_target, v.v_number, coalesce(p_var.unit, '')), 2);
  end if;
  if v.out_of_range then
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, v_id, 'outside_expected_range',
            format('%s: %s %s', p_var.name, v.v_number, coalesce(p_var.unit, '')), 1);
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Workflow functions
-- ---------------------------------------------------------------------------

-- The company owner or a supervisor commits to a run: the qualification must have passed and the
-- agreement must be accepted; the rate and terms in force now are locked to the run.
create function public.commit_run(p_run uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  a public.assignments;
  ag public.agreements;
begin
  select * into r from public.runs where id = p_run for update;
  if not found or r.assignment_id is null then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  select * into a from public.assignments where id = r.assignment_id;
  if not (private.has_role(a.organization_id, 'company_owner')
          or private.has_role(a.organization_id, 'supervisor')) then
    raise exception 'only the company owner or a supervisor commits to runs'
      using errcode = 'insufficient_privilege';
  end if;
  if r.stage <> 'planned' then
    return r.committed_at;
  end if;
  if not exists (select 1 from public.program_qualifications q
                  where q.id = a.qualification_id and q.status = 'passed') then
    raise exception 'the qualification for this program has not passed yet' using errcode = 'P0001';
  end if;
  select ag2.* into ag
    from public.agreements ag2
    join public.agreement_acceptances acc on acc.agreement_id = ag2.id
   where ag2.program_id = r.program_id and ag2.organization_id = a.organization_id
   order by ag2.version desc limit 1;
  if not found then
    raise exception 'accept the agreement before committing to runs' using errcode = 'P0001';
  end if;
  update public.runs
     set stage = 'committed', committed_at = now(), committed_by = auth.uid(),
         agreement_id = ag.id, terms_version = ag.version, rate_minor = ag.rate_per_run_minor,
         currency = ag.currency, payment_terms = ag.payment_terms
   where id = p_run;
  return now();
end;
$$;

-- Log production: actual beside each target, deviations noted; creates the samples from the
-- sampling plan and the observation schedule. p_values: {"variable_key": {"value": .., "note": ..}}.
create function public.log_production(p_run uuid, p_request_id uuid, p_produced_at timestamptz,
  p_values jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_var public.variables;
  v_targets jsonb;
  v_target numeric;
  v_zone text;
  v_local_day date;
  sg public.sample_groups;
  ot public.observation_templates;
  v_sample uuid;
  v_n integer;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.production_request_id = p_request_id then
    return p_run;  -- a retry of the same submission
  end if;
  if r.stage <> 'committed' then
    raise exception 'this run is % and can''t take a production log', r.stage using errcode = 'P0001';
  end if;
  if p_produced_at is null or p_produced_at > now() + interval '5 minutes' then
    raise exception 'production time must not be in the future' using errcode = 'check_violation';
  end if;
  -- Predictions are locked before the first run is produced (spec: designer step 2).
  if exists (select 1 from public.model_predictions mp
              where mp.program_id = r.program_id and mp.locked_at is null) then
    raise exception 'the program has an unlocked model prediction' using errcode = 'P0001', hint = 'QA-038';
  end if;
  if jsonb_typeof(coalesce(p_values, 'null')) <> 'object' then
    raise exception 'values must be an object' using errcode = 'check_violation';
  end if;

  select targets into v_targets from public.design_conditions where id = r.design_condition_id;
  for v_var in
    select * from public.variables
     where protocol_version_id = r.protocol_version_id and stage in ('setup', 'production')
       and data_type <> 'photo'
     order by sort_order, key
  loop
    if not p_values ? v_var.key then
      raise exception '% is required', v_var.name using errcode = 'check_violation';
    end if;
    v_target := coalesce((v_targets ->> v_var.key)::numeric, v_var.target);
    perform private.record_measurement(p_run, v_var, p_values -> v_var.key, v_target, null, null);
  end loop;

  -- Samples from the sampling plan, then the observation schedule in the manufacturer's zone.
  select o.time_zone into v_zone
    from public.assignments a join public.organizations o on o.id = a.organization_id
   where a.id = r.assignment_id;
  v_local_day := (p_produced_at at time zone v_zone)::date;
  v_n := 0;
  for sg in select * from public.sample_groups where protocol_version_id = r.protocol_version_id order by name loop
    for i in 1 .. sg.samples_per_run loop
      v_n := v_n + 1;
      insert into public.samples (run_id, sample_group_id, sample_number, storage_condition)
      values (p_run, sg.id, v_n, sg.storage)
      returning id into v_sample;
      insert into public.custody_events (sample_id, kind, actor) values (v_sample, 'created', auth.uid());
      for ot in select * from public.observation_templates where protocol_version_id = r.protocol_version_id loop
        insert into public.observations (run_id, sample_id, template_id, kind, day_offset,
                                         window_start, window_end, late_until)
        values (p_run, v_sample, ot.id, 'scheduled', ot.day_offset,
          ((v_local_day + ot.day_offset - ot.window_days)::timestamp) at time zone v_zone,
          ((v_local_day + ot.day_offset + ot.window_days + 1)::timestamp) at time zone v_zone,
          ((v_local_day + ot.day_offset + ot.window_days + 1 + ot.late_limit_days)::timestamp) at time zone v_zone);
      end loop;
    end loop;
  end loop;

  update public.runs
     set stage = 'produced', produced_at = p_produced_at, production_logged_by = auth.uid(),
         production_received_at = now(), production_request_id = p_request_id,
         quality_status = 'pending_review', revision = revision + 1
   where id = p_run;
  return p_run;
end;
$$;

-- Scan (or type) a sample label. The first scan activates the sample. Typed IDs are flagged.
-- Returns the sample and the observation that is open now, if any.
create function public.scan_sample(p_code text, p_method public.scan_method)
returns table (sample_id uuid, run_id uuid, sample_code text, open_observation_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
begin
  select * into s from public.samples where code = upper(btrim(p_code)) for update;
  -- Another organisation's sample looks exactly like an unknown one.
  if not found or not private.can_record_on_run(s.run_id) then
    raise exception 'no sample with that ID in your work' using errcode = 'no_data_found';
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

-- Submit a scheduled observation inside its window (or late, up to the late limit, flagged).
-- After the late limit the slot stays as it is; record an unscheduled observation instead (QA-034).
create function public.submit_observation(p_observation uuid, p_request_id uuid,
  p_scan_method public.scan_method, p_values jsonb, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observations;
  v_var public.variables;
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
    return o.id;  -- a retry of the same submission
  end if;
  if o.kind <> 'scheduled' or o.status not in ('scheduled', 'needs_correction') then
    raise exception 'this observation was already submitted' using errcode = 'P0001';
  end if;
  if p_scan_method is null then
    raise exception 'scan the sample first' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.samples s where s.id = o.sample_id and s.status = 'active') then
    raise exception 'the sample is not active; scan its label first' using errcode = 'P0001';
  end if;
  if now() < o.window_start then
    raise exception 'this observation is not due yet; record an unscheduled observation instead'
      using errcode = 'P0001', hint = 'QA-034';
  end if;
  if now() >= o.late_until then
    raise exception 'the late limit has passed; record an unscheduled observation instead'
      using errcode = 'P0001', hint = 'QA-034';
  end if;
  if jsonb_typeof(coalesce(p_values, 'null')) <> 'object' then
    raise exception 'values must be an object' using errcode = 'check_violation';
  end if;

  select variable_keys into v_keys from public.observation_templates where id = o.template_id;
  for v_var in
    select var.* from public.variables var
     where var.protocol_version_id = (select protocol_version_id from public.runs where id = o.run_id)
       and var.key = any (v_keys) and var.data_type <> 'photo'
     order by var.sort_order, var.key
  loop
    if not p_values ? v_var.key then
      raise exception '% is required', v_var.name using errcode = 'check_violation';
    end if;
    perform private.record_measurement(o.run_id, v_var, p_values -> v_var.key, null, o.sample_id, o.id);
  end loop;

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

-- An unscheduled observation of an active sample, at any time (QA-034). It never fills a slot.
create function public.record_unscheduled_observation(p_sample uuid, p_request_id uuid,
  p_scan_method public.scan_method, p_values jsonb, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_id uuid;
  v_var public.variables;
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
  if s.status <> 'active' or p_scan_method is null then
    raise exception 'scan an active sample first' using errcode = 'P0001';
  end if;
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
  for v_var in
    select var.* from public.variables var
     where var.protocol_version_id = (select protocol_version_id from public.runs where id = s.run_id)
       and var.stage = 'observation' and var.data_type <> 'photo' and p_values ? var.key
  loop
    perform private.record_measurement(s.run_id, v_var, p_values -> v_var.key, null, s.id, v_id);
  end loop;
  update public.runs set revision = revision + 1 where id = s.run_id;
  return v_id;
end;
$$;

-- The manufacturer proposes the outcome; a reviewer or expert confirms it (spec: Statuses).
create function public.propose_outcome(p_run uuid, p_outcome public.run_outcome) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  update public.runs set proposed_outcome = p_outcome, revision = revision + 1
   where id = p_run and stage = 'produced';
  if not found then
    raise exception 'log production before proposing an outcome' using errcode = 'P0001';
  end if;
end;
$$;

-- SYNTHETIC DEMO ONLY: simulate days passing on a synthetic run by moving its production time and
-- observation schedule earlier. Refused for every other program type. Audited.
create function public.simulate_days_passing(p_run uuid, p_days integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
  v_shift interval := make_interval(days => p_days);
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers can simulate time' using errcode = 'insufficient_privilege';
  end if;
  select p.program_type into v_type from public.runs r join public.programs p on p.id = r.program_id
   where r.id = p_run;
  if v_type is distinct from 'synthetic' then
    raise exception 'time can only be simulated on synthetic programs' using errcode = 'P0001';
  end if;
  if p_days not between 1 and 60 then
    raise exception 'days must be between 1 and 60' using errcode = 'check_violation';
  end if;
  update public.runs set produced_at = produced_at - v_shift where id = p_run and produced_at is not null;
  update public.observations
     set window_start = window_start - v_shift, window_end = window_end - v_shift,
         late_until = late_until - v_shift
   where run_id = p_run and kind = 'scheduled';
  perform private.audit('runs.time_simulated', 'runs', p_run::text, private.run_org(p_run),
                        jsonb_build_object('days', p_days));
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit: organisation falls back to the row's organization_id; work tables log their changes.
-- ---------------------------------------------------------------------------
create or replace function private.audit_row_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token_hash' end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token_hash' end;
  row_data jsonb := coalesce(new_row, old_row);
  entity text := coalesce(row_data ->> 'id', row_data ->> 'membership_id', row_data ->> 'program_id');
  org uuid;
begin
  org := case tg_table_name
    when 'organizations' then (row_data ->> 'id')::uuid
    when 'membership_roles' then (
      select m.organization_id from public.memberships m
      where m.id = (row_data ->> 'membership_id')::uuid)
    when 'runs' then private.run_org((row_data ->> 'id')::uuid)
    else (row_data ->> 'organization_id')::uuid
  end;
  if tg_op = 'UPDATE' and old_row = new_row then
    return null;
  end if;
  perform private.audit(
    tg_table_name || '.' || case tg_op when 'INSERT' then 'inserted'
                                       when 'UPDATE' then 'updated'
                                       else 'deleted' end,
    tg_table_name,
    entity,
    org,
    jsonb_strip_nulls(jsonb_build_object('old', old_row, 'new', new_row))
  );
  return null;
end;
$$;
create trigger audit_runs after insert or update or delete on public.runs
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security: read-only through the API; writes go through the functions.
-- ---------------------------------------------------------------------------
alter table public.runs enable row level security;
alter table public.samples enable row level security;
alter table public.custody_events enable row level security;
alter table public.observations enable row level security;
alter table public.measurements enable row level security;
alter table public.deviations enable row level security;
alter table public.flags enable row level security;

revoke all on public.runs, public.samples, public.custody_events, public.observations,
  public.measurements, public.deviations, public.flags from anon, authenticated;
grant select on public.runs, public.samples, public.custody_events, public.observations,
  public.measurements, public.deviations to authenticated;
-- Flags are review signals: Datafield staff only.
grant select on public.flags to authenticated;

create policy runs_select on public.runs for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(private.run_org(id)));
create policy samples_select on public.samples for select to authenticated
  using (private.can_read_run(run_id));
create policy custody_events_select on public.custody_events for select to authenticated
  using (exists (select 1 from public.samples s where s.id = sample_id and private.can_read_run(s.run_id)));
create policy observations_select on public.observations for select to authenticated
  using (private.can_read_run(run_id));
create policy measurements_select on public.measurements for select to authenticated
  using (private.can_read_run(run_id));
create policy deviations_select on public.deviations for select to authenticated
  using (private.can_read_run(run_id));
create policy flags_select on public.flags for select to authenticated
  using (private.is_datafield_staff());

revoke all on function private.check_run_design(), private.set_sample_code(),
  private.check_measurement_variable(), private.run_org(uuid), private.can_read_run(uuid),
  private.can_record_on_run(uuid), private.parse_value(public.variables, jsonb),
  private.record_measurement(uuid, public.variables, jsonb, numeric, uuid, uuid),
  public.commit_run(uuid), public.log_production(uuid, uuid, timestamptz, jsonb),
  public.scan_sample(text, public.scan_method),
  public.submit_observation(uuid, uuid, public.scan_method, jsonb, text),
  public.record_unscheduled_observation(uuid, uuid, public.scan_method, jsonb, text),
  public.propose_outcome(uuid, public.run_outcome), public.simulate_days_passing(uuid, integer)
  from public;
grant execute on function private.run_org(uuid), private.can_read_run(uuid),
  private.can_record_on_run(uuid) to authenticated, service_role;
grant execute on function public.commit_run(uuid), public.log_production(uuid, uuid, timestamptz, jsonb),
  public.scan_sample(text, public.scan_method),
  public.submit_observation(uuid, uuid, public.scan_method, jsonb, text),
  public.record_unscheduled_observation(uuid, uuid, public.scan_method, jsonb, text),
  public.propose_outcome(uuid, public.run_outcome), public.simulate_days_passing(uuid, integer)
  to authenticated;
