-- Equipment limits checked against run targets (decision 0006): a run's machines (the company's
-- equipment linked to the approved equipment its steps name) warn where a target or the batch
-- total is outside a limit; units must match; only the company and Tenkara see the warnings.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '931', 'MFR-931');
select pg_temp.slice_fixture('synthetic', '932', 'MFR-932');

with x as (insert into public.approved_equipment (name, model) values ('Convection oven', 'CO-1') returning id)
insert into t select 'oven', id from x;
alter table public.process_steps disable trigger process_steps_locked;
alter table public.formula_ingredients disable trigger formula_ingredients_locked;
insert into public.process_steps (protocol_version_id, step_number, instruction, approved_equipment_id)
values (pg_temp.id('931.protocol'), 1, 'Cure in the oven', pg_temp.id('oven'));
insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity)
values (pg_temp.id('931.protocol'), 'resin', 'Resin', 'kg', 6), (pg_temp.id('931.protocol'), 'filler', 'Filler', 'kg', 5);
alter table public.process_steps enable trigger process_steps_locked;
alter table public.formula_ingredients enable trigger formula_ingredients_locked;

with x as (insert into public.equipment (organization_id, name, approved_equipment_id)
           values (pg_temp.id('931.org'), 'Oven A', pg_temp.id('oven')) returning id)
insert into t select 'ovenA', id from x;
with x as (insert into public.equipment (organization_id, name, approved_equipment_id, retired_at)
           values (pg_temp.id('931.org'), 'Old oven', pg_temp.id('oven'), now()) returning id)
insert into t select 'oldOven', id from x;
insert into public.equipment_constraints (equipment_id, parameter, unit, min_value, max_value) values
  (pg_temp.id('ovenA'), 'Temperature', '°C', null, 20),   -- by name: target 25 °C is above it
  (pg_temp.id('ovenA'), 'thickness', 'µm', 50, 200),      -- by key: target 100 µm is fine
  (pg_temp.id('ovenA'), 'temp', '°F', null, 50),          -- another unit: not compared
  (pg_temp.id('ovenA'), 'Batch size', 'kg', null, 10),    -- the recipe totals 11 kg
  (pg_temp.id('oldOven'), 'temp', '°C', null, 1);         -- retired: ignored

select plan(4);

select pg_temp.act_as(pg_temp.id('df_designer'));
select results_eq($$ select equipment_name, parameter, max_value, target
                       from public.run_equipment_warnings(pg_temp.id('931.run')) order by parameter $$,
  $$ values ('Oven A', 'Batch size', 10::numeric, 11::numeric), ('Oven A', 'Temperature', 20::numeric, 25::numeric) $$,
  'the batch total and a target outside a machine''s limits warn; matching units only; retired machines ignored');
reset role;
select pg_temp.act_as(pg_temp.id('931.operator'));
select is((select count(*)::int from public.run_equipment_warnings(pg_temp.id('931.run'))), 2,
  'the company''s operator sees the warnings');
reset role;
select pg_temp.act_as(pg_temp.id('932.operator'));
select is((select count(*)::int from public.run_equipment_warnings(pg_temp.id('931.run'))), 0,
  'another company sees none');
reset role;
select is((select count(*)::int from public.run_equipment_warnings(pg_temp.id('932.run'))), 0,
  'a run whose steps name no equipment has nothing to check');

select * from finish();
rollback;
