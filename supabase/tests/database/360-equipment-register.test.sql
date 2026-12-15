-- Equipment register (decision 0006): ownership, the Tenkara-approved list, constraints and
-- maintenance logs. Partner-owned machines are maintained by the company; Tenkara-owned by Tenkara.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('synthetic', '902', 'MFR-902');
select pg_temp.act_as(pg_temp.id('901.owner'));
insert into t values ('mixer', public.save_equipment(pg_temp.id('901.org'), null, '{"name": "Mixer A", "model": "HSD-5"}'));
insert into t values ('oven', public.save_equipment(pg_temp.id('901.org'), null, '{"name": "Cure oven"}'));
reset role;

select plan(13);

-- ===================== Approved list =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.save_approved_equipment(null, '{"name": "High-speed disperser", "model": "HSD-5"}') $$,
  '%only Tenkara designers or admins%', 'a manufacturer can''t add to the approved list');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t values ('hsd', public.save_approved_equipment(null, '{"name": "High-speed disperser", "model": "HSD-5"}'));
select is((select count(*)::int from public.approved_equipment), 1, 'a designer adds a model to the approved list');
select lives_ok($$ select public.set_equipment_register(pg_temp.id('oven'), 'tenkara', null) $$,
  'a designer marks the cure oven as Tenkara-owned');
reset role;

-- ===================== Ownership and the approved link =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.set_equipment_register(pg_temp.id('mixer'), 'tenkara', null) $$,
  '%only Tenkara records who owns%', 'a manufacturer can''t change ownership');
select lives_ok($$ select public.set_equipment_register(pg_temp.id('mixer'), 'partner', pg_temp.id('hsd')) $$,
  'the owner links the mixer to the approved model');
select is((select approved_equipment_id from public.equipment where id = pg_temp.id('mixer')), pg_temp.id('hsd'),
  'the link is stored');

-- ===================== Constraints =====================
select throws_like($$ select public.add_equipment_constraint(pg_temp.id('mixer'), '{"parameter": "Batch size", "unit": "L", "min_value": "50", "max_value": "5"}') $$,
  '%equipment_constraints_check%', 'a minimum above the maximum is refused');
select lives_ok($$ select public.add_equipment_constraint(pg_temp.id('mixer'), '{"parameter": "Batch size", "unit": "L", "min_value": "5", "max_value": "50"}') $$,
  'the owner records the mixer''s batch-size range');

-- ===================== Maintenance =====================
select lives_ok($$ select public.record_maintenance(pg_temp.id('mixer'), '{"performed_on": "2026-12-01", "kind": "preventive", "description": "Replaced blade and seals"}') $$,
  'the company logs maintenance on its own machine');
select throws_like($$ select public.record_maintenance(pg_temp.id('oven'), '{"performed_on": "2026-12-01", "kind": "repair", "description": "Fixed heater"}') $$,
  '%Tenkara maintains its own equipment%', 'only Tenkara logs maintenance on Tenkara-owned equipment');
select throws_like($$ select public.record_maintenance(pg_temp.id('mixer'), '{"performed_on": "2999-01-01", "kind": "repair", "description": "Later"}') $$,
  '%not in the future%', 'maintenance can''t be logged in the future');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.record_maintenance(pg_temp.id('oven'), '{"performed_on": "2026-12-02", "kind": "inspection", "description": "Annual inspection"}') $$,
  'Tenkara logs maintenance on its own machine');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.maintenance_logs) + (select count(*)::int from public.equipment_constraints), 0,
  'another company sees none of it');
reset role;

select * from finish();
rollback;
