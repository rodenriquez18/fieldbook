-- Timed steps and judgment calls inside a run (Sam's process protocol, Dec 16; ADR 0009).
-- * A process step can carry a short title, be timed (the operator taps start and finish), have a
--   planned duration, and name the production fields recorded at it, including judgment calls.
--   All of it is part of the design: locked on publish, covered by approval (versions without it hash
--   as before).
-- * run_step_records: one record per step and run, written once, at the moment it happens, with the
--   device's times and the gap between the device clock and the server clock, so steps, values and
--   sensor files can later be lined up on one clock. Values recorded at a step carry the step and the
--   moment (server-aligned).
-- * Production can't be logged until every timed or recording step is recorded; values recorded at a
--   step aren't asked again in the production log.

alter table public.process_steps
  add column title text not null default '' check (length(title) <= 120),
  add column timed boolean not null default false,
  add column planned_seconds integer check (planned_seconds is null or planned_seconds between 1 and 86400),
  add column variable_keys text[] not null default '{}';

create table public.run_step_records (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  step_id uuid not null references public.process_steps (id) on delete restrict,
  -- As the device read them; subtract device_offset_ms for the server's clock.
  started_at timestamptz,
  ended_at timestamptz,
  -- Device clock minus server clock when the record was sent, in milliseconds.
  device_offset_ms integer not null check (abs(device_offset_ms) <= 86400000),
  note text not null default '' check (length(note) <= 1000),
  request_id uuid not null unique,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  received_at timestamptz not null default now(),
  unique (run_id, step_id),
  check (ended_at is null or started_at is null or ended_at >= started_at)
);
create index run_step_records_step on public.run_step_records (step_id);
create trigger run_step_records_append_only before update or delete on public.run_step_records
  for each row execute function private.refuse_change();
create trigger audit_run_step_records after insert on public.run_step_records
  for each row execute function private.audit_row_change();
alter table public.run_step_records enable row level security;
revoke all on public.run_step_records from anon, authenticated;
grant select on public.run_step_records to authenticated;
create policy run_step_records_select on public.run_step_records for select to authenticated
  using ((select private.is_datafield_staff()) or run_id in (select private.my_run_ids()));

-- The moment a value was recorded at a step, on the server's clock.
alter table public.measurements
  add column step_record_id uuid references public.run_step_records (id) on delete restrict,
  add column recorded_at timestamptz;
create index measurements_step_record on public.measurements (step_record_id) where step_record_id is not null;

-- Only record_run_step links a value to its step: it names the record for the rest of its own
-- transaction, and the link is checked against a record that same transaction wrote.
create function private.link_measurement_to_step() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_step uuid := nullif(current_setting('fieldbook.step_record', true), '')::uuid;
  rec public.run_step_records;
begin
  new.step_record_id := null;
  new.recorded_at := null;
  if v_step is null then
    return new;
  end if;
  select x.* into rec
    from public.run_step_records x
    join public.process_steps s on s.id = x.step_id
    join public.variables v on v.id = new.variable_id and v.key = any (s.variable_keys)
   where x.id = v_step and x.run_id = new.run_id and x.received_at = now() and x.recorded_by = auth.uid();
  if found then
    new.step_record_id := rec.id;
    new.recorded_at := coalesce(coalesce(rec.ended_at, rec.started_at)
                                - make_interval(secs => rec.device_offset_ms / 1000.0), rec.received_at);
  end if;
  return new;
end;
$$;
create trigger measurements_step_link before insert on public.measurements
  for each row execute function private.link_measurement_to_step();

create function public.record_run_step(p_run uuid, p_step uuid, p_request_id uuid,
  p_started_at timestamptz, p_ended_at timestamptz, p_values jsonb, p_device_now timestamptz,
  p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  s public.process_steps;
  v_id uuid;
  v_offset_ms integer;
  v_targets jsonb;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  -- A retry of a step already received returns it.
  select id into v_id from public.run_step_records
   where request_id = p_request_id and run_id = p_run and recorded_by = auth.uid();
  if found then
    return v_id;
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.stage <> 'committed' then
    raise exception 'this run is % and its steps can''t be recorded', r.stage using errcode = 'P0001';
  end if;
  perform private.require_guidelines_ack(p_run);
  if exists (select 1 from public.model_predictions mp
              where mp.program_id = r.program_id and mp.locked_at is null) then
    raise exception 'the program has an unlocked model prediction' using errcode = 'P0001', hint = 'QA-038';
  end if;
  select * into s from public.process_steps
   where id = p_step and protocol_version_id = r.protocol_version_id;
  if not found then
    raise exception 'step not found' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.run_step_records where run_id = p_run and step_id = p_step) then
    raise exception 'step % is already recorded', s.step_number using errcode = 'P0001';
  end if;
  if p_device_now is null then
    raise exception 'the device''s time is required' using errcode = 'check_violation';
  end if;
  v_offset_ms := round(extract(epoch from (p_device_now - now())) * 1000)::integer;
  if abs(v_offset_ms) > 86400000 then
    raise exception 'this device''s clock is more than a day off: set it to automatic time'
      using errcode = 'check_violation';
  end if;
  if s.timed and (p_started_at is null or p_ended_at is null) then
    raise exception 'step %: record when it started and when it finished', s.step_number
      using errcode = 'check_violation';
  end if;
  if p_ended_at < p_started_at then
    raise exception 'step %: it can''t finish before it starts', s.step_number using errcode = 'check_violation';
  end if;
  if coalesce(p_ended_at, p_started_at) - make_interval(secs => v_offset_ms / 1000.0)
     > now() + interval '1 minute' then
    raise exception 'step %: the time must not be in the future', s.step_number using errcode = 'check_violation';
  end if;
  insert into public.run_step_records (run_id, step_id, started_at, ended_at, device_offset_ms, note,
                                       request_id, recorded_by)
  values (p_run, p_step, p_started_at, p_ended_at, v_offset_ms, btrim(coalesce(p_note, '')),
          p_request_id, auth.uid())
  returning id into v_id;
  if cardinality(s.variable_keys) > 0 then
    select targets into v_targets from public.design_conditions where id = r.design_condition_id;
    perform set_config('fieldbook.step_record', v_id::text, true);
    perform private.record_values(p_run,
      array(select v from public.variables v where v.protocol_version_id = r.protocol_version_id
              and v.key = any (s.variable_keys) order by v.sort_order, v.key),
      coalesce(p_values, '{}'), v_targets, null, null);
    perform set_config('fieldbook.step_record', '', true);
  end if;
  return v_id;
end;
$$;
revoke all on function public.record_run_step(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_run_step(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, timestamptz, text)
  to authenticated;
revoke all on function private.link_measurement_to_step() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.significant_sha256(p_version uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select encode(sha256(convert_to((jsonb_build_object(
    'acceptance', pv.acceptance_criteria,
    'safety', pv.safety_stop,
    'variables', (select coalesce(jsonb_agg(jsonb_build_object(
        'key', v.key, 'role', v.role, 'type', v.data_type, 'unit', v.unit, 'stage', v.stage,
        'target', v.target, 'tolerance', v.tolerance, 'levels', v.levels, 'choices', v.choices,
        'expected', jsonb_build_array(v.expected_min, v.expected_max),
        'hard', jsonb_build_array(v.hard_min, v.hard_max), 'method', v.method,
        'alternatives', v.alternative_units, 'config', v.config) order by v.key), '[]')
        from public.variables v where v.protocol_version_id = pv.id),
    'conditions', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'control', c.is_control,
        'targets', c.targets, 'replicates', c.replicates)
        || case when c.formula = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('formula', c.formula) end
        order by c.code), '[]')
        from public.design_conditions c where c.protocol_version_id = pv.id),
    'schedule', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day_offset, 'window', t.window_days,
        'late', t.late_limit_days, 'keys', t.variable_keys, 'photo', t.photo_required,
        'optional', t.optional)
        || case when t.video_required then jsonb_build_object('video', true) else '{}'::jsonb end
        || case when t.label_in_photo then jsonb_build_object('label', true) else '{}'::jsonb end
        order by t.day_offset), '[]')
        from public.observation_templates t where t.protocol_version_id = pv.id)
  ) || case
    when not exists (select 1 from public.formula_ingredients i where i.protocol_version_id = pv.id)
     and not exists (select 1 from public.process_steps s where s.protocol_version_id = pv.id)
    then '{}'::jsonb
    else jsonb_build_object(
      'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('key', i.key, 'name', i.name,
          'unit', i.unit, 'quantity', i.quantity, 'tolerance', i.tolerance_pct,
          'specification', i.specification) order by i.key), '[]')
          from public.formula_ingredients i where i.protocol_version_id = pv.id),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.step_number, 'instruction', s.instruction,
          'equipment', s.approved_equipment_id)
          || case when s.title = '' and not s.timed and s.planned_seconds is null
                       and cardinality(s.variable_keys) = 0 then '{}'::jsonb
                  else jsonb_build_object('title', s.title, 'timed', s.timed,
                         'seconds', s.planned_seconds, 'keys', s.variable_keys) end
          order by s.step_number), '[]')
          from public.process_steps s where s.protocol_version_id = pv.id))
  end)::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$function$;

CREATE OR REPLACE FUNCTION public.log_production(p_run uuid, p_request_id uuid, p_produced_at timestamp with time zone, p_values jsonb, p_charges jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.runs;
  v_targets jsonb;
  v_zone text;
  v_local_day date;
  sg public.sample_groups;
  ot public.observation_templates;
  ing public.formula_ingredients;
  v_sample uuid;
  v_n integer;
  v_missing text;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.production_request_id = p_request_id then
    return p_run;
  end if;
  if r.stage <> 'committed' then
    raise exception 'this run is % and can''t take a production log', r.stage using errcode = 'P0001';
  end if;
  perform private.require_guidelines_ack(p_run);
  if p_produced_at is null or p_produced_at > now() + interval '5 minutes' then
    raise exception 'production time must not be in the future' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.model_predictions mp
              where mp.program_id = r.program_id and mp.locked_at is null) then
    raise exception 'the program has an unlocked model prediction' using errcode = 'P0001', hint = 'QA-038';
  end if;
  if jsonb_typeof(coalesce(p_charges, '{}')) <> 'object' then
    raise exception 'charges must be an object' using errcode = 'check_violation';
  end if;
  -- Steps that are timed or record values are recorded first, at the moment they happen (ADR 0009).
  select string_agg(case when s.title = '' then format('step %s', s.step_number)
                         else format('step %s (%s)', s.step_number, s.title) end, ', ' order by s.step_number)
    into v_missing
    from public.process_steps s
   where s.protocol_version_id = r.protocol_version_id
     and (s.timed or cardinality(s.variable_keys) > 0)
     and not exists (select 1 from public.run_step_records x where x.run_id = p_run and x.step_id = s.id);
  if v_missing is not null then
    raise exception 'record these steps first: %', v_missing using errcode = 'P0001';
  end if;
  select targets into v_targets from public.design_conditions where id = r.design_condition_id;
  -- Values recorded at a step aren't asked again here.
  perform private.record_values(p_run,
    array(select v from public.variables v where v.protocol_version_id = r.protocol_version_id
            and v.stage in ('setup', 'production')
            and not exists (select 1 from public.process_steps s
                             where s.protocol_version_id = r.protocol_version_id
                               and v.key = any (s.variable_keys))
          order by v.sort_order, v.key),
    p_values, v_targets, null, null);

  for ing in select * from public.formula_ingredients
              where protocol_version_id = r.protocol_version_id order by sort_order, key loop
    if not coalesce(p_charges, '{}') ? ing.key then
      raise exception '%: record the amount charged and the lot', ing.name using errcode = 'check_violation';
    end if;
    perform private.record_batch_charge(p_run, ing, p_charges -> ing.key, null, null);
  end loop;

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
$function$;

CREATE OR REPLACE FUNCTION private.design_errors(p_version uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select string_agg(problem, '; ') from (
    select format('independent variable %s needs at least 2 levels', key) as problem
      from public.variables
     where protocol_version_id = p_version and role = 'independent' and coalesce(cardinality(levels), 0) < 2
    union all
    select format('choice field %s has no choices', key)
      from public.variables
     where protocol_version_id = p_version and data_type::text in ('single_choice', 'multiple_choice')
       and coalesce(cardinality(choices), 0) = 0
    union all
    select format('table field %s has no columns', key)
      from public.variables
     where protocol_version_id = p_version and data_type::text = 'table'
       and jsonb_array_length(coalesce(config -> 'columns', '[]')) = 0
    union all
    select 'the design has no conditions'
     where not exists (select 1 from public.design_conditions where protocol_version_id = p_version)
    union all
    select 'the sampling plan is empty'
     where not exists (select 1 from public.sample_groups where protocol_version_id = p_version)
    union all
    select 'the observation schedule is empty'
     where not exists (select 1 from public.observation_templates where protocol_version_id = p_version)
    union all
    select format('condition %s sets an amount for %s, which is not an ingredient', c.code, f.key)
      from public.design_conditions c, jsonb_each(c.formula) f
     where c.protocol_version_id = p_version
       and not exists (select 1 from public.formula_ingredients i
                        where i.protocol_version_id = p_version and i.key = f.key)
    union all
    select format('condition %s: the amount of %s must be a number above 0', c.code, f.key)
      from public.design_conditions c, jsonb_each(c.formula) f
     where c.protocol_version_id = p_version
       and (jsonb_typeof(f.value) <> 'number' or (f.value #>> '{}')::numeric <= 0)
    union all
    -- Steps record fields of this version that belong to production (ADR 0009).
    select format('step %s records %s, which is not a field of this version', s.step_number, k)
      from public.process_steps s, unnest(s.variable_keys) k
     where s.protocol_version_id = p_version
       and not exists (select 1 from public.variables v where v.protocol_version_id = p_version and v.key = k)
    union all
    select format('step %s records %s, which is recorded at the observations, not during production',
                  s.step_number, k)
      from public.process_steps s, unnest(s.variable_keys) k
      join public.variables v on v.key = k
     where s.protocol_version_id = p_version and v.protocol_version_id = p_version
       and v.stage = 'observation'
    union all
    select format('%s is recorded at more than one step', k)
      from public.process_steps s, unnest(s.variable_keys) k
     where s.protocol_version_id = p_version
     group by k having count(*) > 1
  ) problems;
$function$;

CREATE OR REPLACE FUNCTION public.design_warnings(p_version uuid)
 RETURNS TABLE(kind text, detail text, acknowledged boolean, reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with conds as (
    select * from public.design_conditions where protocol_version_id = p_version
  ), alloc as (
    select a.*, c.code from public.design_allocations a join conds c on c.id = a.design_condition_id
  ), sites as (
    select count(distinct organization_id) as n from alloc
  ), w as (
    -- Site confounded with treatment (QA-033): a condition runs at only one of several sites.
    select 'site_confounded'::text as kind,
           'Conditions at only one manufacturer: ' || string_agg(code, ', ' order by code) as detail
      from (select code from alloc group by code having count(distinct organization_id) = 1) one
     where (select n from sites) > 1
    having count(*) > 0
    union all
    -- Unbalanced allocation: a condition's runs differ by more than one between sites.
    select 'unbalanced_allocation', 'Run counts per site differ for: ' || string_agg(code, ', ' order by code)
      from (select c.code
              from conds c cross join (select distinct organization_id from alloc) s
              left join alloc a on a.design_condition_id = c.id and a.organization_id = s.organization_id
             group by c.code having max(coalesce(a.runs, 0)) - min(coalesce(a.runs, 0)) > 1) u
     where (select n from sites) > 1
    having count(*) > 0
    union all
    select 'too_few_replicates', 'Fewer than 3 replicates: ' || string_agg(code, ', ' order by code)
      from conds where replicates < 3
    having count(*) > 0
    union all
    select 'no_control', 'The design has no control condition'
     where exists (select 1 from conds) and not exists (select 1 from conds where is_control)
    union all
    -- Two independent variables that always move together can't be separated.
    select 'variables_move_together', format('%s and %s always change together', a.key, b.key)
      from public.variables a join public.variables b
        on b.protocol_version_id = a.protocol_version_id and a.key < b.key
     where a.protocol_version_id = p_version and a.role = 'independent' and b.role = 'independent'
       and (select count(distinct c.targets -> a.key) from conds c where not c.is_control) > 1
       and (select count(distinct (c.targets -> a.key, c.targets -> b.key)) from conds c where not c.is_control)
           = (select count(distinct c.targets -> a.key) from conds c where not c.is_control)
       and (select count(distinct c.targets -> a.key) from conds c where not c.is_control)
           = (select count(distinct c.targets -> b.key) from conds c where not c.is_control)
    union all
    select 'unobserved_outcome', format('%s is never measured', v.key)
      from public.variables v
     where v.protocol_version_id = p_version and v.role = 'dependent'
       -- Recorded during production (for example moisture after drying) counts as measured.
       and v.stage = 'observation'
       and not exists (select 1 from public.observation_templates ot
                        where ot.protocol_version_id = p_version
                          and (v.key = any (ot.variable_keys)
                               or (v.data_type::text in ('photo', 'video') and ot.photo_required)))
    union all
    -- A judgment call recorded with the production log loses the moment it was made (ADR 0009).
    select 'judgment_without_moment',
           format('%s is recorded with the production log, not at a step', v.key)
      from public.variables v
     where v.protocol_version_id = p_version and v.role::text = 'judgment' and v.stage <> 'observation'
       and not exists (select 1 from public.process_steps s
                        where s.protocol_version_id = p_version and v.key = any (s.variable_keys))
  )
  select w.kind, w.detail, ack.id is not null, ack.reason
    from w left join public.design_warning_acks ack
      on ack.protocol_version_id = p_version and ack.kind = w.kind and ack.detail = w.detail
   where private.is_datafield_staff() or private.is_expert();
$function$;
