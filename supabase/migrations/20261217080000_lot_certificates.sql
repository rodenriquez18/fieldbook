-- A supplier certificate on file for every lot charged (Sam's process protocol: "Supplier
-- certificate per lot: on file before the run"; ADR 0009).
-- * An ingredient can require it (opt-in). Its charge must then cite a lot the company recorded on
--   receipt, with a certificate of analysis uploaded; a typed lot is refused, so is a lot without
--   the certificate. The refusal names the ingredient.
-- * Part of what the expert approves (ingredients without it hash as before).

alter table public.formula_ingredients add column coa_required boolean not null default false;

CREATE OR REPLACE FUNCTION private.record_batch_charge(p_run uuid, p_ingredient formula_ingredients, p_entry jsonb, p_reason text, p_revision integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.runs;
  m public.material_receipts;
  v_qty numeric;
  v_target numeric;
  v_lot text;
  v_note text := btrim(coalesce(p_entry ->> 'note', ''));
  v_outside boolean := false;
  v_id uuid;
begin
  select * into r from public.runs where id = p_run;
  if jsonb_typeof(p_entry) <> 'object' then
    raise exception '% needs the amount charged and the lot', p_ingredient.name using errcode = 'check_violation';
  end if;
  begin
    v_qty := (p_entry ->> 'quantity')::numeric;
  exception when others then
    raise exception '%: enter the amount charged as a number', p_ingredient.name using errcode = 'check_violation';
  end;
  if v_qty is null or v_qty <= 0 then
    raise exception '%: enter the amount charged, above 0', p_ingredient.name using errcode = 'check_violation';
  end if;
  if nullif(p_entry ->> 'receipt_id', '') is not null then
    select * into m from public.material_receipts
     where id = (p_entry ->> 'receipt_id')::uuid and organization_id = private.run_org(p_run);
    if not found then
      raise exception '%: that material receipt is not your company''s', p_ingredient.name
        using errcode = 'check_violation';
    end if;
    if m.condition = 'non_conforming' and m.resolved_at is null then
      raise exception '%: lot % was received non-conforming and Tenkara has not resolved it yet',
        p_ingredient.name, m.lot_number using errcode = 'P0001';
    end if;
    v_lot := m.lot_number;
  else
    v_lot := btrim(coalesce(p_entry ->> 'lot', ''));
  end if;
  if length(v_lot) = 0 then
    raise exception '%: give the supplier lot', p_ingredient.name using errcode = 'check_violation';
  end if;
  -- Sam's protocol: the supplier certificate is on file before the run (ADR 0009).
  if p_ingredient.coa_required and (m.id is null or not exists (
       select 1 from public.material_receipt_files f
        where f.receipt_id = m.id and f.kind = 'coa' and f.received_at is not null)) then
    raise exception '%: charge a received lot with its supplier certificate on file', p_ingredient.name
      using errcode = 'P0001';
  end if;
  v_target := private.formula_quantity(r.design_condition_id, p_ingredient);
  if p_ingredient.tolerance_pct is not null
     and abs(v_qty - v_target) > v_target * p_ingredient.tolerance_pct / 100 then
    v_outside := true;
    if length(v_note) = 0 then
      raise exception '%', format('%s: %s %s is outside the formula amount %s %s ± %s%%; add a note',
        p_ingredient.name, v_qty, p_ingredient.unit, v_target, p_ingredient.unit, p_ingredient.tolerance_pct)
        using errcode = 'check_violation';
    end if;
  end if;
  insert into public.batch_charges (run_id, ingredient_id, formula_quantity, quantity, unit, lot_number,
    material_receipt_id, outside_tolerance, note, correction_reason, run_revision, recorded_by)
  values (p_run, p_ingredient.id, v_target, v_qty, p_ingredient.unit, left(v_lot, 120), m.id, v_outside,
    left(v_note, 1000), nullif(btrim(coalesce(p_reason, '')), ''), p_revision, auth.uid())
  returning id into v_id;
  return v_id;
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
          order by s.step_number), '[]')
          from public.process_steps s where s.protocol_version_id = pv.id))
  end)::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$function$;

-- Templates saved before a column existed lack its key; a missing key now takes the column's
-- default instead of failing on a not-null column.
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
    '{"title": "", "timed": false, "variable_keys": [], "equipment_required": false}'::jsonb
      || x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'process_steps', '[]')) x;
end;
$function$;

-- Sam's template: the three actives need their supplier certificate on file ("Record lot number and
-- supplier certificate").
update public.program_templates t
   set snapshot = jsonb_set(t.snapshot, '{formula_ingredients}',
         (select jsonb_agg(case when x ->> 'key' in ('al_hydroxide', 'mg_al_silicate', 'mg_hydroxide')
                                then x || '{"coa_required": true}'::jsonb else x end)
            from jsonb_array_elements(t.snapshot -> 'formula_ingredients') x))
 where t.name = 'Wet granulation: chewable antacid tablet (Sam''s example, estimates)';
