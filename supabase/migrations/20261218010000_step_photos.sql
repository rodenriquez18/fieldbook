-- Photos and short videos taken at a step (Sam's process protocol: "Weigh each ingredient. Type in
-- the weight and photograph the scale"; "photograph the label"; at the hand squeeze call, "Photo and
-- short video with the QR label in frame"; ADR 0009).
-- * A step can require a photo and/or a short video. Part of what the expert approves (steps without
--   them hash as before).
-- * They are run-level evidence (as production photos are), sent from the step, then attached to the
--   step's record when it is saved. Only the person who took them, on the same run, once received,
--   and not already attached to a step or an incident. Links are append-only.

alter table public.process_steps
  add column photo_required boolean not null default false,
  add column video_required boolean not null default false;

create table public.run_step_evidence (
  step_record_id uuid not null references public.run_step_records (id) on delete restrict,
  evidence_id uuid primary key references public.evidence (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index run_step_evidence_record on public.run_step_evidence (step_record_id);
create trigger run_step_evidence_append_only before update or delete on public.run_step_evidence
  for each row execute function private.refuse_change();
alter table public.run_step_evidence enable row level security;
revoke all on public.run_step_evidence from anon, authenticated;
grant select on public.run_step_evidence to authenticated;
create policy run_step_evidence_select on public.run_step_evidence for select to authenticated
  using ((select private.is_datafield_staff())
         or exists (select 1 from public.run_step_records x
                     where x.id = step_record_id and x.run_id in (select private.my_run_ids())));

drop function public.record_run_step(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, timestamptz, text);
CREATE OR REPLACE FUNCTION public.record_run_step(p_run uuid, p_step uuid, p_request_id uuid, p_started_at timestamp with time zone, p_ended_at timestamp with time zone, p_values jsonb, p_device_now timestamp with time zone, p_note text DEFAULT ''::text, p_evidence uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.runs;
  s public.process_steps;
  v_id uuid;
  v_offset_ms integer;
  v_targets jsonb;
  v_ev uuid;
  e public.evidence;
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
  -- Photos and videos taken at the step: run-level evidence of this run, sent by this person, received,
  -- and not already attached to a step or an incident (ADR 0009).
  foreach v_ev in array coalesce(p_evidence, '{}') loop
    select * into e from public.evidence where id = v_ev;
    if e.id is null or e.uploaded_by is distinct from auth.uid() then
      raise exception 'evidence not found' using errcode = 'no_data_found';
    end if;
    if e.run_id <> p_run or e.sample_id is not null or e.observation_id is not null then
      raise exception 'a step''s photo is a photo of the same run, not of a sample check'
        using errcode = 'check_violation';
    end if;
    if e.status <> 'received' then
      raise exception 'a photo or video of step % has not finished uploading', s.step_number using errcode = 'P0001';
    end if;
    if exists (select 1 from public.run_step_evidence x where x.evidence_id = v_ev)
       or exists (select 1 from public.incident_evidence x where x.evidence_id = v_ev) then
      raise exception 'that photo is already attached elsewhere' using errcode = 'check_violation';
    end if;
  end loop;
  if s.photo_required and not exists (select 1 from public.evidence x
                                       where x.id = any (coalesce(p_evidence, '{}')) and x.kind = 'photo') then
    raise exception 'step %: take the photo first', s.step_number using errcode = 'check_violation';
  end if;
  if s.video_required and not exists (select 1 from public.evidence x
                                       where x.id = any (coalesce(p_evidence, '{}')) and x.kind = 'video') then
    raise exception 'step %: record the short video first', s.step_number using errcode = 'check_violation';
  end if;
  insert into public.run_step_records (run_id, step_id, started_at, ended_at, device_offset_ms, note,
                                       request_id, recorded_by)
  values (p_run, p_step, p_started_at, p_ended_at, v_offset_ms, btrim(coalesce(p_note, '')),
          p_request_id, auth.uid())
  returning id into v_id;
  insert into public.run_step_evidence (step_record_id, evidence_id)
  select v_id, x from unnest(coalesce(p_evidence, '{}')) x;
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
$function$;

revoke all on function public.record_run_step(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, timestamptz, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.record_run_step(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, timestamptz, text, uuid[])
  to authenticated;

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
        || case when g.id is null then '{}'::jsonb else jsonb_build_object('kind', g.name) end
        order by t.day_offset, g.name nulls first), '[]')
        from public.observation_templates t
        left join public.sample_groups g on g.id = t.sample_group_id
       where t.protocol_version_id = pv.id)
  ) || case
    when not exists (select 1 from public.formula_ingredients i where i.protocol_version_id = pv.id)
     and not exists (select 1 from public.process_steps s where s.protocol_version_id = pv.id)
    then '{}'::jsonb
    else jsonb_build_object(
      'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('key', i.key, 'name', i.name,
          'unit', i.unit, 'quantity', i.quantity, 'tolerance', i.tolerance_pct,
          'specification', i.specification)
          || case when i.coa_required then jsonb_build_object('coa', true) else '{}'::jsonb end
          order by i.key), '[]')
          from public.formula_ingredients i where i.protocol_version_id = pv.id),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.step_number, 'instruction', s.instruction,
          'equipment', s.approved_equipment_id)
          || case when s.title = '' and not s.timed and s.planned_seconds is null
                       and cardinality(s.variable_keys) = 0 then '{}'::jsonb
                  else jsonb_build_object('title', s.title, 'timed', s.timed,
                         'seconds', s.planned_seconds, 'keys', s.variable_keys) end
          || case when s.equipment_required then jsonb_build_object('required', true) else '{}'::jsonb end
          || case when s.photo_required then jsonb_build_object('photo', true) else '{}'::jsonb end
          || case when s.video_required then jsonb_build_object('video', true) else '{}'::jsonb end
          order by s.step_number), '[]')
          from public.process_steps s where s.protocol_version_id = pv.id))
  end)::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$function$;

CREATE OR REPLACE FUNCTION private.apply_snapshot(p_version uuid, s jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.protocol_versions
     set acceptance_criteria = coalesce(s ->> 'acceptance_criteria', ''),
         safety_stop = coalesce(s ->> 'safety_stop', ''),
         photo_protocol = coalesce(s ->> 'photo_protocol', '')
   where id = p_version;
  insert into public.variables select (jsonb_populate_record(null::public.variables,
    '{"method": "", "sort_order": 0, "alternative_units": [], "config": {}}'::jsonb
      || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'variables', '[]')) x;
  insert into public.design_conditions select (jsonb_populate_record(null::public.design_conditions,
    '{"label": "", "is_control": false, "targets": {}, "replicates": 1, "formula": {}}'::jsonb || x
      || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'conditions', '[]')) x;
  insert into public.sample_groups select (jsonb_populate_record(null::public.sample_groups,
    '{"container": "", "storage": ""}'::jsonb || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'sample_groups', '[]')) x;
  insert into public.observation_templates select (jsonb_populate_record(null::public.observation_templates,
    '{"window_days": 1, "late_limit_days": 2, "variable_keys": [], "photo_required": false, "optional": false,
      "video_required": false, "label_in_photo": false}'::jsonb
      || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version,
      'sample_group_id', (select g.id from public.sample_groups g
                           where g.protocol_version_id = p_version and g.name = x ->> 'sample_group')))).*
    from jsonb_array_elements(coalesce(s -> 'observation_templates', '[]')) x;
  insert into public.guidelines select (jsonb_populate_record(null::public.guidelines,
    '{"sort_order": 0}'::jsonb || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guidelines', '[]')) x;
  insert into public.guideline_files select (jsonb_populate_record(null::public.guideline_files,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guideline_files', '[]')) x;
  insert into public.formula_ingredients select (jsonb_populate_record(null::public.formula_ingredients,
    '{"specification": "", "sort_order": 0, "coa_required": false}'::jsonb
      || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'formula_ingredients', '[]')) x;
  insert into public.process_steps select (jsonb_populate_record(null::public.process_steps,
    '{"title": "", "timed": false, "variable_keys": [], "equipment_required": false,
      "photo_required": false, "video_required": false}'::jsonb
      || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'process_steps', '[]')) x;
end;
$function$;

-- A step that only asks for a photo or video is recorded before production too.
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
     and (s.timed or cardinality(s.variable_keys) > 0 or s.photo_required or s.video_required)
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
      for ot in select * from public.observation_templates
                  where protocol_version_id = r.protocol_version_id
                    -- A check-in for every sample kind, or for this one (ADR 0009).
                    and (sample_group_id is null or sample_group_id = sg.id) loop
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

-- Sam's template: photograph the labels and the scale; photo and short video at the hand squeeze call.
update public.program_templates t
   set snapshot = jsonb_set(t.snapshot, '{process_steps}',
         (select jsonb_agg(case x ->> 'title'
                             when 'Log the materials' then x || '{"photo_required": true}'::jsonb
                             when 'Weigh' then x || '{"photo_required": true}'::jsonb
                             when 'Hand squeeze call' then x || '{"photo_required": true, "video_required": true}'::jsonb
                             else x end)
            from jsonb_array_elements(t.snapshot -> 'process_steps') x))
 where t.name = 'Wet granulation: chewable antacid tablet (Sam''s example, estimates)';
