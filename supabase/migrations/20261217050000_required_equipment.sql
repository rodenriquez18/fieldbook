-- The same type and size of equipment at every site (Sam's process protocol: "The second site must
-- have the same type and size of mixer. A different mixer is a different process"; ADR 0009).
-- * A process step on Tenkara-approved equipment can require it. Opt-in per step: steps that only
--   name equipment keep working as before.
-- * A company commits to runs only when its equipment register holds that approved model (not
--   retired); the refusal says which.
-- * The designer is warned when runs are allocated to a site without it.
-- * Part of what the expert approves (steps without it hash as before).

alter table public.process_steps
  add column equipment_required boolean not null default false,
  add constraint process_steps_required_needs_equipment
    check (not equipment_required or approved_equipment_id is not null);

CREATE OR REPLACE FUNCTION public.commit_run(p_run uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.runs;
  a public.assignments;
  ag public.agreements;
  v_missing text;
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
  if private.evaluate_qualification(a.qualification_id) is distinct from 'passed' then
    raise exception 'the qualification for this program has not passed yet' using errcode = 'P0001', hint = 'QA-032';
  end if;
  if private.amendment_pending(r.program_id, a.organization_id) then
    raise exception 'an amendment is waiting for acceptance; new runs start once it is accepted'
      using errcode = 'P0001', hint = 'QA-025';
  end if;
  -- Steps that require their Tenkara-approved equipment run only where the company has it (ADR 0009).
  select string_agg(distinct format('%s %s', ae.name, ae.model), ', ') into v_missing
    from public.process_steps s
    join public.approved_equipment ae on ae.id = s.approved_equipment_id
   where s.protocol_version_id = r.protocol_version_id and s.equipment_required
     and not exists (select 1 from public.equipment e
                      where e.organization_id = a.organization_id and e.retired_at is null
                        and e.approved_equipment_id = s.approved_equipment_id);
  if v_missing is not null then
    raise exception 'this program runs only on %: add it to your equipment register, linked to the approved model',
      btrim(v_missing) using errcode = 'P0001';
  end if;
  ag := private.accepted_agreement(r.program_id, a.organization_id);
  if ag.id is null then
    raise exception 'accept the agreement before committing to runs' using errcode = 'P0001';
  end if;
  update public.runs
     set stage = 'committed', committed_at = now(), committed_by = auth.uid(),
         agreement_id = ag.id, terms_version = ag.version, rate_minor = ag.rate_per_run_minor,
         currency = ag.currency, payment_terms = ag.payment_terms
   where id = p_run;
  return now();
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
          || case when s.equipment_required then jsonb_build_object('required', true) else '{}'::jsonb end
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
    union all
    -- Runs allocated to a site without the required equipment can't be committed there (ADR 0009).
    select 'site_lacks_equipment',
           format('%s has no %s', o.code, btrim(format('%s %s', ae.name, ae.model)))
      from (select distinct organization_id from alloc) al
      join public.organizations o on o.id = al.organization_id
      join public.process_steps s on s.protocol_version_id = p_version and s.equipment_required
      join public.approved_equipment ae on ae.id = s.approved_equipment_id
     where not exists (select 1 from public.equipment e
                        where e.organization_id = al.organization_id and e.retired_at is null
                          and e.approved_equipment_id = s.approved_equipment_id)
  )
  select w.kind, w.detail, ack.id is not null, ack.reason
    from w left join public.design_warning_acks ack
      on ack.protocol_version_id = p_version and ack.kind = w.kind and ack.detail = w.detail
   where private.is_datafield_staff() or private.is_expert();
$function$;
