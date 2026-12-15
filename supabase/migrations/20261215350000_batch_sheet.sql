-- Batch sheet and material lots (ADR 0006 section 1; Ben's "work orders: batch sheet, ingredients,
-- processing instructions, parameters, approved equipment").
--
-- Design time, part of the protocol version (locked on publish, copied with new versions and
-- templates, covered by expert approval):
--   * formula_ingredients: each ingredient's amount per batch, unit, tolerance and specification.
--     A design condition may set its own amount per ingredient (design_conditions.formula).
--   * process_steps: numbered processing instructions, each optionally naming the Tenkara-approved
--     equipment it runs on.
--   QC checks are the production variables already in the design (target, expected range).
--
-- Run time: batch_charges record, per ingredient, the amount actually charged and the supplier lot,
-- optionally linked to the company's material receipt (so lineage reaches the certificate of
-- analysis). They are recorded with the production log, in the same transaction, and never edited:
-- a correction supersedes the charge with a reason, like a corrected measurement.

alter table public.design_conditions
  add column formula jsonb not null default '{}' check (jsonb_typeof(formula) = 'object');

create table public.formula_ingredients (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name text not null check (length(btrim(name)) between 1 and 200),
  unit text not null check (length(btrim(unit)) between 1 and 20),
  quantity numeric not null check (quantity > 0),
  -- Allowed difference between the charged and the formula amount, in percent; null: no limit.
  tolerance_pct numeric check (tolerance_pct is null or tolerance_pct between 0 and 100),
  specification text not null default '' check (length(specification) <= 500),
  sort_order integer not null default 0,
  unique (protocol_version_id, key)
);
create index formula_ingredients_protocol on public.formula_ingredients (protocol_version_id, sort_order);
create trigger formula_ingredients_locked before insert or update or delete on public.formula_ingredients
  for each row execute function private.refuse_locked_protocol_child();
create trigger audit_formula_ingredients after insert or update or delete on public.formula_ingredients
  for each row execute function private.audit_row_change();

create table public.process_steps (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  step_number integer not null check (step_number between 1 and 99),
  instruction text not null check (length(btrim(instruction)) between 1 and 2000),
  approved_equipment_id uuid references public.approved_equipment (id) on delete restrict,
  unique (protocol_version_id, step_number)
);
create trigger process_steps_locked before insert or update or delete on public.process_steps
  for each row execute function private.refuse_locked_protocol_child();
create trigger audit_process_steps after insert or update or delete on public.process_steps
  for each row execute function private.audit_row_change();

create table public.batch_charges (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  ingredient_id uuid not null references public.formula_ingredients (id) on delete restrict,
  -- The formula amount for this run's condition, frozen when charged.
  formula_quantity numeric not null check (formula_quantity > 0),
  quantity numeric not null check (quantity > 0),
  unit text not null,
  lot_number text not null check (length(btrim(lot_number)) between 1 and 120),
  material_receipt_id uuid references public.material_receipts (id) on delete restrict,
  outside_tolerance boolean not null default false,
  note text not null default '' check (length(note) <= 1000),
  correction_reason text check (length(btrim(correction_reason)) between 1 and 1000),
  run_revision integer,
  superseded_by uuid references public.batch_charges (id) on delete restrict,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  check (not outside_tolerance or length(btrim(note)) > 0),
  check ((correction_reason is null) = (run_revision is null))
);
-- One current charge per ingredient: the functions that write charges lock the run row first.
create index batch_charges_run on public.batch_charges (run_id, ingredient_id) where superseded_by is null;
create index batch_charges_receipt on public.batch_charges (material_receipt_id)
  where material_receipt_id is not null;

-- Charges are never changed or removed; the only update marks one superseded, once.
create function private.batch_charges_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.superseded_by is not null or new.superseded_by is null
     or (to_jsonb(new) - 'superseded_by') is distinct from (to_jsonb(old) - 'superseded_by') then
    raise exception 'a batch charge is never changed; correct it instead' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger batch_charges_guard before update or delete on public.batch_charges
  for each row execute function private.batch_charges_guard();
create trigger audit_batch_charges after insert or update on public.batch_charges
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table public.formula_ingredients enable row level security;
alter table public.process_steps enable row level security;
alter table public.batch_charges enable row level security;
revoke all on public.formula_ingredients, public.process_steps, public.batch_charges from anon, authenticated;
grant select, insert, update, delete on public.formula_ingredients, public.process_steps to authenticated;
grant select on public.batch_charges to authenticated;

create policy formula_ingredients_select on public.formula_ingredients for select to authenticated
  using (private.can_read_protocol(protocol_version_id) or private.is_expert());
create policy formula_ingredients_write on public.formula_ingredients for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy process_steps_select on public.process_steps for select to authenticated
  using (private.can_read_protocol(protocol_version_id) or private.is_expert());
create policy process_steps_write on public.process_steps for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy batch_charges_select on public.batch_charges for select to authenticated
  using (private.can_read_run(run_id));

-- ---------------------------------------------------------------------------
-- Design: copies, approval hash, hard checks
-- ---------------------------------------------------------------------------
create or replace function private.design_snapshot(p_version uuid) returns jsonb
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
                     from public.guidelines g where g.protocol_version_id = pv.id),
    'guideline_files', (select coalesce(jsonb_agg(to_jsonb(f) - 'id' - 'protocol_version_id'), '[]')
                          from public.guideline_files f
                         where f.protocol_version_id = pv.id and f.received_at is not null),
    'formula_ingredients', (select coalesce(jsonb_agg(to_jsonb(i) - 'id' - 'protocol_version_id'), '[]')
                              from public.formula_ingredients i where i.protocol_version_id = pv.id),
    'process_steps', (select coalesce(jsonb_agg(to_jsonb(s) - 'id' - 'protocol_version_id'), '[]')
                        from public.process_steps s where s.protocol_version_id = pv.id))
  from public.protocol_versions pv where pv.id = p_version;
$$;

create or replace function private.apply_snapshot(p_version uuid, s jsonb) returns void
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
    jsonb_build_object('formula', '{}'::jsonb) || x
      || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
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
$$;

-- The recipe is part of what an expert approves. Versions without one hash exactly as before, so
-- approvals given before this migration stay valid.
create or replace function private.significant_sha256(p_version uuid) returns text
language sql stable
security definer
set search_path = ''
as $$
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
        'optional', t.optional) order by t.day_offset), '[]')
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
          'equipment', s.approved_equipment_id) order by s.step_number), '[]')
          from public.process_steps s where s.protocol_version_id = pv.id))
  end)::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$$;

create or replace function private.design_errors(p_version uuid) returns text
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
  ) problems;
$$;

-- A designer sets (or, with null, clears) one condition's own amount for one ingredient.
create function public.set_condition_formula(p_condition uuid, p_ingredient_key text, p_quantity numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.design_conditions;
begin
  if not private.is_designer() then
    raise exception 'only Tenkara designers change a design' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.design_conditions where id = p_condition for update;
  if not found then
    raise exception 'condition not found' using errcode = 'no_data_found';
  end if;
  if not exists (select 1 from public.formula_ingredients
                  where protocol_version_id = c.protocol_version_id and key = p_ingredient_key) then
    raise exception 'no ingredient %', p_ingredient_key using errcode = 'check_violation';
  end if;
  if p_quantity is not null and p_quantity <= 0 then
    raise exception 'the amount must be above 0' using errcode = 'check_violation';
  end if;
  -- The lock trigger refuses this on a published version (QA-004).
  update public.design_conditions
     set formula = case when p_quantity is null then formula - p_ingredient_key
                        else formula || jsonb_build_object(p_ingredient_key, p_quantity) end
   where id = p_condition;
end;
$$;

-- ---------------------------------------------------------------------------
-- Run time: charges with the production log
-- ---------------------------------------------------------------------------

-- The formula amount of one ingredient for a run's condition.
create function private.formula_quantity(p_condition uuid, p_ingredient public.formula_ingredients)
returns numeric
language sql stable
security definer
set search_path = ''
as $$
  select coalesce((select (c.formula ->> p_ingredient.key)::numeric
                     from public.design_conditions c where c.id = p_condition), p_ingredient.quantity);
$$;

-- Record one charge. p_entry: {"quantity": n, "lot": "...", "receipt_id": uuid?, "note": "..."}.
-- With a receipt, the lot is the receipt's; a non-conforming receipt Tenkara hasn't resolved is refused.
create function private.record_batch_charge(p_run uuid, p_ingredient public.formula_ingredients,
  p_entry jsonb, p_reason text, p_revision integer) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- Log production now also takes the batch charges: {"ingredient_key": {entry}}. Every ingredient
-- of the version needs one; versions without a recipe take none.
drop function public.log_production(uuid, uuid, timestamptz, jsonb);
create function public.log_production(p_run uuid, p_request_id uuid, p_produced_at timestamptz,
  p_values jsonb, p_charges jsonb default '{}') returns uuid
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
  ing public.formula_ingredients;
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
  if jsonb_typeof(coalesce(p_charges, '{}')) <> 'object' then
    raise exception 'charges must be an object' using errcode = 'check_violation';
  end if;
  select targets into v_targets from public.design_conditions where id = r.design_condition_id;
  perform private.record_values(p_run,
    array(select v from public.variables v where v.protocol_version_id = r.protocol_version_id
            and v.stage in ('setup', 'production') order by v.sort_order, v.key),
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
$$;

-- Correct a charge (wrong amount or lot), with a reason. Same rules as correcting a measurement:
-- the run goes back to review, and a correction after verification or payment is flagged.
create function public.correct_batch_charge(p_charge uuid, p_entry jsonb, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.batch_charges;
  r public.runs;
  ing public.formula_ingredients;
  v_new uuid;
  v_was public.data_quality;
begin
  select * into c from public.batch_charges where id = p_charge for update;
  if not found or not private.can_record_on_run(c.run_id) then
    raise exception 'charge not found' using errcode = 'no_data_found';
  end if;
  if c.superseded_by is not null then
    raise exception 'this charge was already corrected; correct the latest one' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason for the correction' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = c.run_id for update;
  if r.quality_status not in ('pending_review', 'needs_correction', 'verified') then
    raise exception 'this run is % and can''t be corrected here', r.quality_status using errcode = 'P0001';
  end if;
  v_was := r.quality_status;
  update public.runs
     set revision = revision + 1,
         quality_status = 'pending_review',
         expert_status = case when v_was = 'pending_review' then expert_status else 'not_required' end
   where id = r.id
  returning * into r;
  select * into ing from public.formula_ingredients where id = c.ingredient_id;
  v_new := private.record_batch_charge(r.id, ing, p_entry, p_reason, r.revision);
  update public.batch_charges set superseded_by = v_new where id = c.id;
  if v_was = 'verified' then
    insert into public.flags (run_id, kind, detail, risk_weight)
    values (r.id, 'corrected_after_verification',
            format('%s charge corrected after verification: %s', ing.name, btrim(p_reason)), 2);
    if exists (select 1 from public.payments p where p.assignment_id = r.assignment_id) then
      insert into public.flags (run_id, kind, detail, risk_weight)
      values (r.id, 'correction_after_payment',
              format('%s charge corrected after payment: reconcile the payment', ing.name), 5);
    end if;
  end if;
  return v_new;
end;
$$;

revoke all on function public.log_production(uuid, uuid, timestamptz, jsonb, jsonb),
  public.correct_batch_charge(uuid, jsonb, text), public.set_condition_formula(uuid, text, numeric)
  from public, anon, authenticated;
grant execute on function public.log_production(uuid, uuid, timestamptz, jsonb, jsonb),
  public.correct_batch_charge(uuid, jsonb, text), public.set_condition_formula(uuid, text, numeric)
  to authenticated;
revoke all on function private.formula_quantity(uuid, public.formula_ingredients),
  private.record_batch_charge(uuid, public.formula_ingredients, jsonb, text, integer),
  private.batch_charges_guard() from public, anon, authenticated;
