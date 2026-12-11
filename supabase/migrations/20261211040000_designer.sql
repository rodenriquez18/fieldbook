-- M4 Experiment designer (spec: Experiment designer; Guidelines; Program types and expert approval;
-- Design warnings; Units; Versioning; Templates). QA-002, QA-004, QA-031, QA-033, QA-038.
--
-- * Units: one standard unit per number field from a built-in catalogue; an operator may enter an
--   allowed alternative, which is converted, and both the entry and the converted value are kept.
-- * Field types: multiple choice, date/time and repeating tables are stored in measurements.value_json
--   / value_text; photo, video and instrument files are evidence, not typed values. A field can be
--   optional, or conditional ("shown only if another answer matches").
-- * Design: conditions generated from the levels (full factorial) plus an optional control;
--   allocation of conditions to manufacturers; design warnings that must each be acknowledged with
--   a reason before publishing (QA-033).
-- * Expert approval: a real program can't be published without an expert's approval of that exact
--   version, recording the expert, their qualifications, scope and limitations (QA-031). A new
--   version needs re-approval only when something significant changed (variables, levels, methods,
--   acceptance, safety or schedule); otherwise the earlier approval carries over.
-- * Versioning: edits go into a new draft version copied from the last one (QA-004).
-- * Guidelines per protocol version; operators acknowledge them before their first task, and again
--   for a new version.
-- * Templates: any program design can be saved and reused.

-- Anyone with the expert reviewer role, at Datafield or an expert partner.
create function private.is_expert() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where mr.role = 'expert_reviewer'
  );
$$;

-- ---------------------------------------------------------------------------
-- Units catalogue
-- ---------------------------------------------------------------------------
create table public.units (
  code text primary key,
  dimension text not null,
  -- base = value * to_base_factor + to_base_offset (base unit has factor 1, offset 0)
  to_base_factor numeric not null check (to_base_factor > 0),
  to_base_offset numeric not null default 0,
  sort_order integer not null default 0
);
insert into public.units (code, dimension, to_base_factor, to_base_offset, sort_order) values
  ('g', 'mass', 1, 0, 1), ('kg', 'mass', 1000, 0, 2), ('mg', 'mass', 0.001, 0, 3),
  ('lb', 'mass', 453.59237, 0, 4), ('oz', 'mass', 28.349523125, 0, 5),
  ('mL', 'volume', 1, 0, 1), ('L', 'volume', 1000, 0, 2), ('µL', 'volume', 0.001, 0, 3),
  ('°C', 'temperature', 1, 0, 1), ('K', 'temperature', 1, -273.15, 2),
  ('°F', 'temperature', 0.55555555555555555556, -17.77777777777777777778, 3),
  ('RPM', 'rotational speed', 1, 0, 1),
  ('mm', 'length', 1, 0, 1), ('µm', 'length', 0.001, 0, 2), ('nm', 'length', 0.000001, 0, 3),
  ('cm', 'length', 10, 0, 4), ('m', 'length', 1000, 0, 5), ('in', 'length', 25.4, 0, 6),
  ('mil', 'length', 0.0254, 0, 7),
  ('s', 'time', 1, 0, 1), ('min', 'time', 60, 0, 2), ('h', 'time', 3600, 0, 3), ('d', 'time', 86400, 0, 4),
  ('Pa', 'pressure', 1, 0, 1), ('kPa', 'pressure', 1000, 0, 2), ('bar', 'pressure', 100000, 0, 3),
  ('mbar', 'pressure', 100, 0, 4), ('psi', 'pressure', 6894.757293168, 0, 5),
  ('cP', 'viscosity', 1, 0, 1), ('mPa·s', 'viscosity', 1, 0, 2), ('Pa·s', 'viscosity', 1000, 0, 3),
  ('P', 'viscosity', 100, 0, 4),
  ('pH', 'pH', 1, 0, 1),
  ('%', 'percent', 1, 0, 1),
  ('% RH', 'relative humidity', 1, 0, 1),
  ('rating 0-5', 'rating', 1, 0, 1), ('rating 1-10', 'rating', 1, 0, 2),
  ('count', 'count', 1, 0, 1);

alter table public.units enable row level security;
revoke all on public.units from anon, authenticated;
grant select on public.units to authenticated;
create policy units_select on public.units for select to authenticated using (true);

-- Every number field's unit comes from the catalogue.
alter table public.variables
  add constraint variables_unit_fk foreign key (unit) references public.units (code),
  add column alternative_units text[] not null default '{}',
  -- help, example, required (default true), show_if {"key","equals"}, table columns and total
  add column config jsonb not null default '{}' check (jsonb_typeof(config) = 'object');

-- Alternative units must measure the same thing as the field's unit.
create function private.check_variable_units() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(new.alternative_units) > 0 and (
       new.unit is null or exists (
         select 1 from unnest(new.alternative_units) alt
          where not exists (select 1 from public.units a join public.units b on a.dimension = b.dimension
                             where a.code = alt and b.code = new.unit))) then
    raise exception 'alternative units of % must measure the same quantity as %', new.name, new.unit
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger variables_units before insert or update on public.variables
  for each row execute function private.check_variable_units();

-- Measurements keep the original entry and the converted value.
alter table public.measurements
  add column value_json jsonb,
  add column entered_value numeric,
  add column entered_unit text references public.units (code);
alter table public.measurements drop constraint measurements_check;
alter table public.measurements
  add constraint measurements_one_value check (num_nonnulls(value_number, value_boolean, value_text, value_json) = 1);

-- ---------------------------------------------------------------------------
-- Value parsing for every typed field (replaces the M3 version)
-- ---------------------------------------------------------------------------
drop function private.parse_value(public.variables, jsonb);
create function private.parse_value(p_var public.variables, p_entry jsonb,
  out v_number numeric, out v_boolean boolean, out v_text text, out v_json jsonb,
  out out_of_range boolean, out entered_value numeric, out entered_unit text)
language plpgsql
stable
set search_path = ''
as $$
declare
  raw jsonb := p_entry -> 'value';
  v_unit text := nullif(p_entry ->> 'unit', '');
  f_in numeric; o_in numeric; f_out numeric; o_out numeric;
  col jsonb;
  row_obj jsonb;
  v_total numeric;
  v_cell jsonb;
begin
  out_of_range := false;
  if raw is null or jsonb_typeof(raw) = 'null' then
    raise exception 'a value is required for %', p_var.name using errcode = 'check_violation';
  end if;
  case p_var.data_type::text
    when 'number', 'integer' then
      if jsonb_typeof(raw) <> 'number' then
        raise exception '% must be a number', p_var.name using errcode = 'check_violation';
      end if;
      v_number := raw::numeric;
      -- An allowed alternative unit is converted; the original entry is kept.
      if v_unit is not null and v_unit is distinct from p_var.unit then
        if not v_unit = any (p_var.alternative_units) then
          raise exception '% can''t be entered in %', p_var.name, v_unit using errcode = 'check_violation';
        end if;
        select to_base_factor, to_base_offset into f_in, o_in from public.units where code = v_unit;
        select to_base_factor, to_base_offset into f_out, o_out from public.units where code = p_var.unit;
        entered_value := v_number;
        entered_unit := v_unit;
        v_number := round(((v_number * f_in + o_in) - o_out) / f_out, 10);
      end if;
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
    when 'multiple_choice' then
      if jsonb_typeof(raw) <> 'array' or jsonb_array_length(raw) = 0 or exists (
           select 1 from jsonb_array_elements(raw) e
            where jsonb_typeof(e) <> 'string' or not (e #>> '{}' = any (coalesce(p_var.choices, '{}')))) then
        raise exception '% must be one or more of the listed choices', p_var.name using errcode = 'check_violation';
      end if;
      select jsonb_agg(distinct e order by e) into v_json from jsonb_array_elements(raw) e;
    when 'datetime' then
      if jsonb_typeof(raw) <> 'string' then
        raise exception '% must be a date and time', p_var.name using errcode = 'check_violation';
      end if;
      begin
        v_text := to_char((raw #>> '{}')::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
      exception when others then
        raise exception '% must be a date and time', p_var.name using errcode = 'check_violation';
      end;
    when 'text' then
      if jsonb_typeof(raw) <> 'string' then
        raise exception '% must be text', p_var.name using errcode = 'check_violation';
      end if;
      v_text := raw #>> '{}';
    when 'table' then
      -- Repeating table, e.g. a formulation: rows of the configured columns; a numeric column may
      -- have to total a value (e.g. % totals 100).
      if jsonb_typeof(raw) <> 'array' or jsonb_array_length(raw) = 0 then
        raise exception '% needs at least one row', p_var.name using errcode = 'check_violation';
      end if;
      for row_obj in select * from jsonb_array_elements(raw) loop
        if jsonb_typeof(row_obj) <> 'object' then
          raise exception '% has a malformed row', p_var.name using errcode = 'check_violation';
        end if;
        for col in select * from jsonb_array_elements(coalesce(p_var.config -> 'columns', '[]')) loop
          v_cell := row_obj -> (col ->> 'key');
          if (v_cell is null or jsonb_typeof(v_cell) = 'null' or v_cell #>> '{}' = '')
             and coalesce((col ->> 'required')::boolean, true) then
            raise exception '% : % is required in every row', p_var.name, col ->> 'label' using errcode = 'check_violation';
          end if;
          if col ->> 'type' = 'number' and v_cell is not null and jsonb_typeof(v_cell) <> 'null'
             and jsonb_typeof(v_cell) <> 'number' then
            raise exception '% : % must be a number', p_var.name, col ->> 'label' using errcode = 'check_violation';
          end if;
        end loop;
      end loop;
      if p_var.config ? 'total' then
        select sum((r ->> (p_var.config #>> '{total,column}'))::numeric) into v_total from jsonb_array_elements(raw) r;
        if abs(coalesce(v_total, 0) - (p_var.config #>> '{total,equals}')::numeric)
           > coalesce((p_var.config #>> '{total,tolerance}')::numeric, 0) then
          raise exception '% : % must total % (now %)', p_var.name, p_var.config #>> '{total,column}',
            p_var.config #>> '{total,equals}', coalesce(v_total, 0) using errcode = 'check_violation';
        end if;
      end if;
      v_json := raw;
    else
      raise exception '% is captured as evidence, not typed', p_var.name using errcode = 'check_violation';
  end case;
end;
$$;

-- Typed fields (evidence fields are captured as files).
create function private.is_typed(p_var public.variables) returns boolean
language sql immutable
set search_path = ''
as $$ select p_var.data_type::text not in ('photo', 'video', 'instrument_file'); $$;

-- Does a field apply to this submission? Optional fields may be left out; a conditional field
-- applies only when the other answer matches (spec: conditional field).
create function private.field_applies(p_var public.variables, p_values jsonb) returns boolean
language sql immutable
set search_path = ''
as $$
  select case
    when p_var.config ? 'show_if' then
      coalesce(p_values -> (p_var.config #>> '{show_if,key}') -> 'value' = p_var.config #> '{show_if,equals}', false)
    else true end;
$$;

create or replace function private.record_measurement(p_run uuid, p_var public.variables, p_entry jsonb,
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
    value_number, value_boolean, value_text, value_json, unit, entered_value, entered_unit,
    out_of_expected_range, outside_tolerance, note, recorded_by)
  values (p_run, p_sample, p_observation, p_var.id, p_var.stage, p_target,
    v.v_number, v.v_boolean, v.v_text, v.v_json, p_var.unit, v.entered_value, v.entered_unit,
    v.out_of_range, v_outside, v_note, auth.uid())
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

-- Record a set of values: every applicable, required typed field must be present.
create function private.record_values(p_run uuid, p_vars public.variables[], p_values jsonb,
  p_targets jsonb, p_sample uuid, p_observation uuid, p_only_given boolean default false) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_var public.variables;
begin
  if jsonb_typeof(coalesce(p_values, 'null')) <> 'object' then
    raise exception 'values must be an object' using errcode = 'check_violation';
  end if;
  foreach v_var in array p_vars loop
    continue when not private.is_typed(v_var) or not private.field_applies(v_var, p_values);
    if not p_values ? v_var.key then
      continue when p_only_given or not coalesce((v_var.config ->> 'required')::boolean, true);
      raise exception '% is required', v_var.name using errcode = 'check_violation';
    end if;
    perform private.record_measurement(p_run, v_var, p_values -> v_var.key,
      coalesce((p_targets ->> v_var.key)::numeric, v_var.target), p_sample, p_observation);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Guidelines (per protocol version) and acknowledgements
-- ---------------------------------------------------------------------------
create type public.guideline_kind as enum ('procedure', 'safety', 'photography', 'labelling', 'storage', 'problems');

create table public.guidelines (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  kind public.guideline_kind not null,
  body text not null check (length(btrim(body)) > 0),
  sort_order integer not null default 0
);
create index guidelines_protocol on public.guidelines (protocol_version_id);
create trigger guidelines_locked before insert or update or delete on public.guidelines
  for each row execute function private.refuse_locked_protocol_child();

create table public.guideline_acks (
  protocol_version_id uuid not null references public.protocol_versions (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  acknowledged_at timestamptz not null default now(),
  primary key (protocol_version_id, user_id)
);
create trigger guideline_acks_append_only before update or delete on public.guideline_acks
  for each row execute function private.refuse_change();

create function public.acknowledge_guidelines(p_version uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.can_read_protocol(p_version) then
    raise exception 'protocol not found' using errcode = 'no_data_found';
  end if;
  insert into public.guideline_acks (protocol_version_id, user_id) values (p_version, auth.uid())
  on conflict do nothing;
  return (select acknowledged_at from public.guideline_acks where protocol_version_id = p_version and user_id = auth.uid());
end;
$$;

-- Operators acknowledge the guidelines of a run's protocol version before their first task on it.
create function private.require_guidelines_ack(p_run uuid) returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_version uuid := (select protocol_version_id from public.runs where id = p_run);
begin
  if exists (select 1 from public.guidelines where protocol_version_id = v_version)
     and not exists (select 1 from public.guideline_acks where protocol_version_id = v_version and user_id = auth.uid()) then
    raise exception 'read and acknowledge the guidelines for this protocol first' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The operator functions, now with every field type, units, conditional fields and guidelines
-- ---------------------------------------------------------------------------
create or replace function public.log_production(p_run uuid, p_request_id uuid, p_produced_at timestamptz,
  p_values jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_targets jsonb;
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
  select targets into v_targets from public.design_conditions where id = r.design_condition_id;
  perform private.record_values(p_run,
    array(select v from public.variables v where v.protocol_version_id = r.protocol_version_id
            and v.stage in ('setup', 'production') order by v.sort_order, v.key),
    p_values, v_targets, null, null);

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
-- Design: allocation, generation, warnings and acknowledgements
-- ---------------------------------------------------------------------------
-- How many runs of each condition each manufacturer is planned to make (spec: designer step 4).
create table public.design_allocations (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  design_condition_id uuid not null references public.design_conditions (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  runs integer not null check (runs > 0),
  unique (design_condition_id, organization_id)
);
create trigger design_allocations_locked before insert or update or delete on public.design_allocations
  for each row execute function private.refuse_locked_protocol_child();

create table public.design_warning_acks (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  kind text not null,
  detail text not null,
  reason text not null check (length(btrim(reason)) > 0),
  acknowledged_by uuid not null references public.profiles (id) on delete restrict,
  acknowledged_at timestamptz not null default now(),
  unique (protocol_version_id, kind, detail)
);
create trigger design_warning_acks_locked before insert or update or delete on public.design_warning_acks
  for each row execute function private.refuse_locked_protocol_child();

-- Full factorial of the independent variables' levels, plus an optional control. Draft only.
create function public.generate_design(p_version uuid, p_include_control boolean, p_replicates integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers design programs' using errcode = 'insufficient_privilege';
  end if;
  if p_replicates is null or p_replicates < 1 then
    raise exception 'replicates must be at least 1' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.runs where protocol_version_id = p_version) then
    raise exception 'this version already has runs' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.variables where protocol_version_id = p_version and role = 'independent'
                and coalesce(cardinality(levels), 0) < 2) then
    raise exception 'every independent variable needs at least 2 levels' using errcode = 'check_violation';
  end if;
  delete from public.design_conditions where protocol_version_id = p_version;  -- refused if published
  with recursive vars as (
    select row_number() over (order by sort_order, key) as n, key, levels
      from public.variables where protocol_version_id = p_version and role = 'independent'
  ), combos (n, targets) as (
    select 0::bigint, '{}'::jsonb
    union all
    select v.n, c.targets || jsonb_build_object(v.key, l)
      from combos c join vars v on v.n = c.n + 1 cross join unnest(v.levels) l
  ), final as (
    select targets from combos where n = (select count(*) from vars) and (select count(*) from vars) > 0
  )
  insert into public.design_conditions (protocol_version_id, code, label, targets, replicates)
  select p_version, 'C' || row_number() over (order by targets::text),
         (select string_agg(format('%s %s', t.value, coalesce(v.unit, '')), ', ' order by v.sort_order, v.key)
            from jsonb_each(f.targets) t join public.variables v on v.protocol_version_id = p_version and v.key = t.key),
         targets, p_replicates
    from final f;
  get diagnostics v_count = row_count;
  if p_include_control then
    insert into public.design_conditions (protocol_version_id, code, label, is_control, targets, replicates)
    values (p_version, 'Control', 'Control (defined by the designer)', true, '{}', p_replicates);
    v_count := v_count + 1;
  end if;
  return v_count;
end;
$$;

-- Design warnings (spec: Design warnings). These catch common mistakes; they don't prove a design
-- sound, which is why expert approval exists.
create function public.design_warnings(p_version uuid)
returns table (kind text, detail text, acknowledged boolean, reason text)
language sql
stable
security definer
set search_path = ''
as $$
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
       and not exists (select 1 from public.observation_templates ot
                        where ot.protocol_version_id = p_version
                          and (v.key = any (ot.variable_keys)
                               or (v.data_type::text in ('photo', 'video') and ot.photo_required)))
  )
  select w.kind, w.detail, ack.id is not null, ack.reason
    from w left join public.design_warning_acks ack
      on ack.protocol_version_id = p_version and ack.kind = w.kind and ack.detail = w.detail
   where private.is_datafield_staff() or private.is_expert();
$$;

create function public.acknowledge_design_warning(p_version uuid, p_kind text, p_detail text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers acknowledge warnings' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.design_warnings(p_version) w where w.kind = p_kind and w.detail = p_detail) then
    raise exception 'that warning no longer applies' using errcode = 'P0001';
  end if;
  insert into public.design_warning_acks (protocol_version_id, kind, detail, reason, acknowledged_by)
  values (p_version, p_kind, p_detail, btrim(p_reason), auth.uid())
  on conflict (protocol_version_id, kind, detail) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Experts and approvals
-- ---------------------------------------------------------------------------
-- Qualifications are recorded as given; who counts as qualified is a business decision (M0-B).
create table public.expert_profiles (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  qualifications text not null check (length(btrim(qualifications)) > 0),
  fields text not null default '',
  synthetic boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.expert_approvals (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete restrict,
  expert_id uuid not null references public.profiles (id) on delete restrict,
  -- Snapshot of the expert's qualifications at approval time.
  qualifications text not null,
  scope text not null check (length(btrim(scope)) > 0),
  limitations text not null default '',
  -- The significant content this approval covers (variables, levels, methods, acceptance, safety,
  -- schedule); a later version with the same content keeps the approval.
  significant_sha256 text not null check (significant_sha256 ~ '^[0-9a-f]{64}$'),
  acknowledged_warnings jsonb not null default '[]',
  approved_at timestamptz not null default now(),
  unique (protocol_version_id, expert_id)
);
create trigger expert_approvals_append_only before update or delete on public.expert_approvals
  for each row execute function private.refuse_change();

alter table public.protocol_versions add column created_by uuid references public.profiles (id) on delete set null default auth.uid();

-- SHA-256 of the parts of a version whose change needs re-approval.
create function private.significant_sha256(p_version uuid) returns text
language sql stable
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(jsonb_build_object(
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
        'targets', c.targets, 'replicates', c.replicates) order by c.code), '[]')
        from public.design_conditions c where c.protocol_version_id = pv.id),
    'schedule', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day_offset, 'window', t.window_days,
        'late', t.late_limit_days, 'keys', t.variable_keys, 'photo', t.photo_required,
        'optional', t.optional) order by t.day_offset), '[]')
        from public.observation_templates t where t.protocol_version_id = pv.id)
  )::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$$;

-- Hard design checks (errors, not warnings): what a version must have before approval or publish.
create function private.design_errors(p_version uuid) returns text
language sql stable
security definer
set search_path = ''
as $$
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
  ) problems;
$$;

-- An expert approves the exact version (QA-031). The expert sees every acknowledged warning.
create function public.approve_protocol_version(p_version uuid, p_scope text, p_limitations text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.protocol_versions;
  v_quals text;
  v_problem text;
  v_id uuid;
begin
  if not private.is_expert() then
    raise exception 'only expert reviewers approve designs' using errcode = 'insufficient_privilege';
  end if;
  select qualifications into v_quals from public.expert_profiles where user_id = auth.uid();
  if v_quals is null then
    raise exception 'record your expert profile and qualifications first' using errcode = 'P0001';
  end if;
  select * into v from public.protocol_versions where id = p_version;
  if not found then
    raise exception 'protocol version not found' using errcode = 'no_data_found';
  end if;
  if v.status <> 'draft' then
    raise exception 'only a draft version is approved before publishing' using errcode = 'P0001';
  end if;
  if v.created_by = auth.uid() then
    raise exception 'the designer of a version can''t approve it' using errcode = 'P0001';
  end if;
  v_problem := private.design_errors(p_version);
  if v_problem is not null then
    raise exception 'design check failed: %', v_problem using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.design_warnings(p_version) w where not w.acknowledged) then
    raise exception 'every design warning must be acknowledged by the designer first' using errcode = 'P0001', hint = 'QA-033';
  end if;
  insert into public.expert_approvals (protocol_version_id, expert_id, qualifications, scope, limitations,
    significant_sha256, acknowledged_warnings)
  values (p_version, auth.uid(), v_quals, btrim(p_scope), coalesce(btrim(p_limitations), ''),
    private.significant_sha256(p_version),
    (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'detail', w.detail, 'reason', w.reason)), '[]')
       from public.design_warnings(p_version) w))
  returning id into v_id;
  return v_id;
end;
$$;

-- Publish: hard checks, every warning acknowledged (QA-033), and for real programs an expert
-- approval covering this version's significant content (QA-031). Publishing locks it (QA-004).
create or replace function public.publish_protocol_version(p_version uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.protocol_versions;
  v_type public.program_type;
  v_problem text;
  v_hash text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers publish protocols' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.protocol_versions where id = p_version for update;
  if not found then
    raise exception 'protocol version not found' using errcode = 'no_data_found';
  end if;
  if v.status = 'published' then
    return v.published_at;
  end if;
  v_problem := private.design_errors(p_version);
  if v_problem is not null then
    raise exception 'design check failed: %', v_problem using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.design_warnings(p_version) w where not w.acknowledged) then
    raise exception 'acknowledge every design warning with a reason before publishing'
      using errcode = 'P0001', hint = 'QA-033';
  end if;
  select program_type into v_type from public.programs where id = v.program_id;
  if v_type = 'real' then
    v_hash := private.significant_sha256(p_version);
    if not exists (
      select 1 from public.expert_approvals ea
      join public.protocol_versions pv on pv.id = ea.protocol_version_id
      where pv.program_id = v.program_id and ea.significant_sha256 = v_hash
    ) then
      raise exception 'a real program needs expert approval of this design before publishing'
        using errcode = 'P0001', hint = 'QA-031';
    end if;
  end if;
  update public.protocol_versions set status = 'published', published_at = now() where id = p_version;
  update public.programs set status = 'active' where id = v.program_id and status = 'designing';
  return now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Programs, versions and templates
-- ---------------------------------------------------------------------------
-- A design snapshot of one version (everything a new version or a template needs).
create function private.design_snapshot(p_version uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'acceptance_criteria', pv.acceptance_criteria, 'safety_stop', pv.safety_stop,
    'photo_protocol', pv.photo_protocol,
    'variables', (select coalesce(jsonb_agg(to_jsonb(v) - 'id' - 'protocol_version_id'), '[]')
                    from public.variables v where v.protocol_version_id = pv.id),
    'conditions', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'protocol_version_id'), '[]')
                     from public.design_conditions c where c.protocol_version_id = pv.id),
    'sample_groups', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                        from public.sample_groups g where g.protocol_version_id = pv.id),
    'observation_templates', (select coalesce(jsonb_agg(to_jsonb(t) - 'id' - 'protocol_version_id'), '[]')
                                from public.observation_templates t where t.protocol_version_id = pv.id),
    'guidelines', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                     from public.guidelines g where g.protocol_version_id = pv.id))
  from public.protocol_versions pv where pv.id = p_version;
$$;

create function private.apply_snapshot(p_version uuid, s jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.protocol_versions
     set acceptance_criteria = coalesce(s ->> 'acceptance_criteria', ''),
         safety_stop = coalesce(s ->> 'safety_stop', ''),
         photo_protocol = coalesce(s ->> 'photo_protocol', '')
   where id = p_version;
  insert into public.variables select (jsonb_populate_record(null::public.variables,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'variables', '[]')) x;
  insert into public.design_conditions select (jsonb_populate_record(null::public.design_conditions,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'conditions', '[]')) x;
  insert into public.sample_groups select (jsonb_populate_record(null::public.sample_groups,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'sample_groups', '[]')) x;
  insert into public.observation_templates select (jsonb_populate_record(null::public.observation_templates,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'observation_templates', '[]')) x;
  insert into public.guidelines select (jsonb_populate_record(null::public.guidelines,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guidelines', '[]')) x;
end;
$$;

-- Create a program with its confidential record and an empty draft version 1. The code is the
-- next free three-digit number.
create function public.create_program(p_name text, p_type public.program_type, p_template uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_version uuid;
  v_code text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers create programs' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_name, ''))) = 0 then
    raise exception 'name the program' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('fieldbook.program_code'));
  select lpad((coalesce(max(code::int), 0) + 1)::text, 3, '0') into v_code from public.programs;
  insert into public.programs (code, name, program_type) values (v_code, btrim(p_name), p_type)
  returning id into v_id;
  insert into public.program_confidential (program_id) values (v_id);
  insert into public.protocol_versions (program_id, version) values (v_id, 1) returning id into v_version;
  if p_template is not null then
    perform private.apply_snapshot(v_version, (select snapshot from public.program_templates where id = p_template));
  end if;
  return v_id;
end;
$$;

-- Edits after publishing go into a new draft version copied from the latest one (QA-004).
create function public.create_protocol_version(p_program uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last public.protocol_versions;
  v_id uuid;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers edit programs' using errcode = 'insufficient_privilege';
  end if;
  select * into v_last from public.protocol_versions where program_id = p_program order by version desc limit 1 for update;
  if not found then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
  if v_last.status = 'draft' then
    return v_last.id;  -- one draft at a time
  end if;
  insert into public.protocol_versions (program_id, version) values (p_program, v_last.version + 1)
  returning id into v_id;
  perform private.apply_snapshot(v_id, private.design_snapshot(v_last.id));
  -- The allocation to manufacturers carries over (matched by condition code), and so do warning
  -- acknowledgements, but only for warnings that are word for word the same.
  insert into public.design_allocations (protocol_version_id, design_condition_id, organization_id, runs)
  select v_id, nc.id, a.organization_id, a.runs
    from public.design_allocations a
    join public.design_conditions oc on oc.id = a.design_condition_id
    join public.design_conditions nc on nc.protocol_version_id = v_id and nc.code = oc.code
   where a.protocol_version_id = v_last.id;
  insert into public.design_warning_acks (protocol_version_id, kind, detail, reason, acknowledged_by, acknowledged_at)
  select v_id, kind, detail, reason, acknowledged_by, acknowledged_at
    from public.design_warning_acks where protocol_version_id = v_last.id;
  return v_id;
end;
$$;

create table public.program_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  source_protocol_version_id uuid references public.protocol_versions (id) on delete set null,
  snapshot jsonb not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create function public.save_program_template(p_version uuid, p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers save templates' using errcode = 'insufficient_privilege';
  end if;
  insert into public.program_templates (name, source_protocol_version_id, snapshot, created_by)
  values (btrim(p_name), p_version, private.design_snapshot(p_version), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create trigger audit_expert_approvals after insert on public.expert_approvals
  for each row execute function private.audit_row_change();
create trigger audit_expert_profiles after insert or update on public.expert_profiles
  for each row execute function private.audit_row_change();
create trigger audit_design_warning_acks after insert on public.design_warning_acks
  for each row execute function private.audit_row_change();
create trigger audit_guideline_acks after insert on public.guideline_acks
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.guidelines enable row level security;
alter table public.guideline_acks enable row level security;
alter table public.design_allocations enable row level security;
alter table public.design_warning_acks enable row level security;
alter table public.expert_profiles enable row level security;
alter table public.expert_approvals enable row level security;
alter table public.program_templates enable row level security;

revoke all on public.guidelines, public.guideline_acks, public.design_allocations,
  public.design_warning_acks, public.expert_profiles, public.expert_approvals,
  public.program_templates from anon, authenticated;
grant select, insert, update, delete on public.guidelines, public.design_allocations to authenticated;
grant select on public.guideline_acks, public.design_warning_acks, public.expert_approvals,
  public.program_templates to authenticated;
grant select, insert, update on public.expert_profiles to authenticated;

create policy guidelines_select on public.guidelines for select to authenticated
  using (private.can_read_protocol(protocol_version_id) or private.is_expert());
create policy guidelines_write on public.guidelines for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy guideline_acks_select on public.guideline_acks for select to authenticated
  using (user_id = auth.uid() or private.is_datafield_staff());
create policy design_allocations_select on public.design_allocations for select to authenticated
  using (private.is_datafield_staff() or private.is_expert());
create policy design_allocations_write on public.design_allocations for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy design_warning_acks_select on public.design_warning_acks for select to authenticated
  using (private.is_datafield_staff() or private.is_expert());
create policy expert_profiles_select on public.expert_profiles for select to authenticated
  using (user_id = auth.uid() or private.is_datafield_staff());
create policy expert_profiles_insert on public.expert_profiles for insert to authenticated
  with check (private.is_datafield_admin());
create policy expert_profiles_update on public.expert_profiles for update to authenticated
  using (private.is_datafield_admin()) with check (private.is_datafield_admin());
create policy expert_approvals_select on public.expert_approvals for select to authenticated
  using (private.is_datafield_staff() or private.is_expert());
create policy program_templates_select on public.program_templates for select to authenticated
  using (private.is_datafield_staff());

-- Experts (including expert partners) read the designs they are asked to approve, with the
-- objective. Manufacturers still never read confidential tables (QA-002).
create policy programs_select_expert on public.programs for select to authenticated
  using (private.is_expert());
create policy program_confidential_select_expert on public.program_confidential for select to authenticated
  using (private.is_expert());
create policy protocol_versions_select_expert on public.protocol_versions for select to authenticated
  using (private.is_expert());
create policy variables_select_expert on public.variables for select to authenticated
  using (private.is_expert());
create policy design_conditions_select_expert on public.design_conditions for select to authenticated
  using (private.is_expert());
create policy sample_groups_select_expert on public.sample_groups for select to authenticated
  using (private.is_expert());
create policy observation_templates_select_expert on public.observation_templates for select to authenticated
  using (private.is_expert());
create policy model_predictions_select_expert on public.model_predictions for select to authenticated
  using (private.is_expert());

-- Functions: explicit grants only (default privileges are off since 20261211030000).
revoke all on function private.check_variable_units(), private.parse_value(public.variables, jsonb),
  private.is_typed(public.variables), private.field_applies(public.variables, jsonb),
  private.record_values(uuid, public.variables[], jsonb, jsonb, uuid, uuid, boolean),
  private.require_guidelines_ack(uuid), private.is_expert(), private.significant_sha256(uuid),
  private.design_errors(uuid), private.design_snapshot(uuid), private.apply_snapshot(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function private.is_expert() to authenticated, service_role;
revoke all on function public.acknowledge_guidelines(uuid),
  public.generate_design(uuid, boolean, integer), public.design_warnings(uuid),
  public.acknowledge_design_warning(uuid, text, text, text),
  public.approve_protocol_version(uuid, text, text), public.create_program(text, public.program_type, uuid),
  public.create_protocol_version(uuid), public.save_program_template(uuid, text)
  from public, anon;
grant execute on function public.acknowledge_guidelines(uuid),
  public.generate_design(uuid, boolean, integer), public.design_warnings(uuid),
  public.acknowledge_design_warning(uuid, text, text, text),
  public.approve_protocol_version(uuid, text, text), public.create_program(text, public.program_type, uuid),
  public.create_protocol_version(uuid), public.save_program_template(uuid, text)
  to authenticated;
