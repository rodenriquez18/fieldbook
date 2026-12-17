-- Tests per sample kind (Sam's process protocol, Dec 16; ADR 0009). One run gives several kinds of
-- sample (wet mix, dried granules, tablets, tablets for the outside lab, tablets for storage tests),
-- each with its own tests and time points (up to 24 months).
-- * A check-in (observation template) can be for one sample kind; without one it is for every kind,
--   as before. The same day can have a check-in per kind.
-- * Sample kind names are unique within a version; copies (new versions, program templates) link a
--   check-in to the copy's own kind by name.
-- * Part of what the expert approves (versions without kinds hash as before); a kind no check-in
--   covers is a design warning.

alter table public.sample_groups
  add constraint sample_groups_version_name_key unique (protocol_version_id, name);

alter table public.observation_templates
  add column sample_group_id uuid references public.sample_groups (id) on delete cascade;
create index observation_templates_group on public.observation_templates (sample_group_id)
  where sample_group_id is not null;
alter table public.observation_templates
  drop constraint observation_templates_protocol_version_id_day_offset_key;
alter table public.observation_templates
  add constraint observation_templates_slot_key unique nulls not distinct (protocol_version_id, sample_group_id, day_offset);

-- The kind must belong to the same version.
create function private.check_template_sample_group() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sample_group_id is not null and not exists (
       select 1 from public.sample_groups g
        where g.id = new.sample_group_id and g.protocol_version_id = new.protocol_version_id) then
    raise exception 'the sample kind belongs to another version' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger observation_templates_sample_group before insert or update on public.observation_templates
  for each row execute function private.check_template_sample_group();
revoke all on function private.check_template_sample_group() from public, anon, authenticated;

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

CREATE OR REPLACE FUNCTION private.design_snapshot(p_version uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'acceptance_criteria', pv.acceptance_criteria, 'safety_stop', pv.safety_stop,
    'photo_protocol', pv.photo_protocol,
    'variables', (select coalesce(jsonb_agg(to_jsonb(v) - 'id' - 'protocol_version_id'), '[]')
                    from public.variables v where v.protocol_version_id = pv.id),
    'conditions', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'protocol_version_id'), '[]')
                     from public.design_conditions c where c.protocol_version_id = pv.id),
    'sample_groups', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                        from public.sample_groups g where g.protocol_version_id = pv.id),
    -- A check-in names its sample kind by name, so a copy links to the copy's own kind.
    'observation_templates', (select coalesce(jsonb_agg(to_jsonb(t) - 'id' - 'protocol_version_id' - 'sample_group_id'
                                  || case when g.id is null then '{}'::jsonb
                                          else jsonb_build_object('sample_group', g.name) end), '[]')
                                from public.observation_templates t
                                left join public.sample_groups g on g.id = t.sample_group_id
                               where t.protocol_version_id = pv.id),
    'guidelines', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                     from public.guidelines g where g.protocol_version_id = pv.id),
    'guideline_files', (select coalesce(jsonb_agg(to_jsonb(f) - 'id' - 'protocol_version_id'), '[]')
                          from public.guideline_files f
                         where f.protocol_version_id = pv.id and f.received_at is not null),
    'formula_ingredients', (select coalesce(jsonb_agg(to_jsonb(i) - 'id' - 'protocol_version_id'), '[]')
                              from public.formula_ingredients i where i.protocol_version_id = pv.id),
    'process_steps', (select coalesce(jsonb_agg(to_jsonb(s) - 'id' - 'protocol_version_id'), '[]')
                        from public.process_steps s where s.protocol_version_id = pv.id))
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
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'variables', '[]')) x;
  insert into public.design_conditions select (jsonb_populate_record(null::public.design_conditions,
    jsonb_build_object('formula', '{}'::jsonb) || x
      || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'conditions', '[]')) x;
  insert into public.sample_groups select (jsonb_populate_record(null::public.sample_groups,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'sample_groups', '[]')) x;
  insert into public.observation_templates select (jsonb_populate_record(null::public.observation_templates,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version,
      'sample_group_id', (select g.id from public.sample_groups g
                           where g.protocol_version_id = p_version and g.name = x ->> 'sample_group')))).*
    from jsonb_array_elements(coalesce(s -> 'observation_templates', '[]')) x;
  insert into public.guidelines select (jsonb_populate_record(null::public.guidelines,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guidelines', '[]')) x;
  insert into public.guideline_files select (jsonb_populate_record(null::public.guideline_files,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guideline_files', '[]')) x;
  insert into public.formula_ingredients select (jsonb_populate_record(null::public.formula_ingredients,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'formula_ingredients', '[]')) x;
  insert into public.process_steps select (jsonb_populate_record(null::public.process_steps,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'process_steps', '[]')) x;
end;
$function$;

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
    union all
    -- A sample kind no check-in covers is labelled and stored but never tested (ADR 0009).
    select 'sample_kind_untested', format('%s has no check-ins', g.name)
      from public.sample_groups g
     where g.protocol_version_id = p_version
       and not exists (select 1 from public.observation_templates ot
                        where ot.protocol_version_id = p_version
                          and (ot.sample_group_id is null or ot.sample_group_id = g.id))
       and exists (select 1 from public.observation_templates ot where ot.protocol_version_id = p_version)
  )
  select w.kind, w.detail, ack.id is not null, ack.reason
    from w left join public.design_warning_acks ack
      on ack.protocol_version_id = p_version and ack.kind = w.kind and ack.detail = w.detail
   where private.is_datafield_staff() or private.is_expert();
$function$;
