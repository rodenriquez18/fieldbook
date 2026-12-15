-- Batch sheet and material lots (decision 0006 section 1): the recipe (ingredients, amounts per
-- condition, process steps) is part of the design, locked on publish, copied to new versions and
-- covered by expert approval; production records the amount charged and the supplier lot for every
-- ingredient, linked to the company's own receipts; charges are corrected, never edited.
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

select plan(30);

-- The published version gets a recipe (fixture set-up bypasses the lock, as a migration would).
insert into public.approved_equipment (name, model) values ('High-shear mixer', 'HSM-20');
insert into t select 'mixer', id from public.approved_equipment where name = 'High-shear mixer';
alter table public.formula_ingredients disable trigger formula_ingredients_locked;
alter table public.process_steps disable trigger process_steps_locked;
alter table public.design_conditions disable trigger design_conditions_locked;
insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity, tolerance_pct, sort_order)
values (pg_temp.id('901.protocol'), 'resin', 'Resin', 'kg', 10, 2, 1),
       (pg_temp.id('901.protocol'), 'water', 'Water', 'kg', 5, null, 2);
insert into public.process_steps (protocol_version_id, step_number, instruction, approved_equipment_id)
values (pg_temp.id('901.protocol'), 1, 'Charge resin, mix 10 min at 800 rpm', pg_temp.id('mixer')),
       (pg_temp.id('901.protocol'), 2, 'Add water slowly', null);
update public.design_conditions set formula = '{"resin": 12}' where id = pg_temp.id('901.condition');
alter table public.formula_ingredients enable trigger formula_ingredients_locked;
alter table public.process_steps enable trigger process_steps_locked;
alter table public.design_conditions enable trigger design_conditions_locked;

-- ===================== Design =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity)
                      values (pg_temp.id('901.protocol'), 'pigment', 'Pigment', 'kg', 1) $$,
  '%published and locked%', 'QA-004: a published version''s recipe can''t change');
insert into t values ('v2', public.create_protocol_version(pg_temp.id('901.program')));
select is((select count(*)::int from public.formula_ingredients where protocol_version_id = pg_temp.id('v2')), 2,
  'a new version copies the ingredients');
select is((select count(*)::int from public.process_steps where protocol_version_id = pg_temp.id('v2')
              and approved_equipment_id = pg_temp.id('mixer')), 1,
  'a new version copies the steps with their approved equipment');
select is((select formula from public.design_conditions where protocol_version_id = pg_temp.id('v2')),
  '{"resin": 12}'::jsonb, 'a new version copies each condition''s own amounts');
insert into t values ('v2c', (select id from public.design_conditions where protocol_version_id = pg_temp.id('v2')));
reset role;
insert into t values ('hash1', md5(private.significant_sha256(pg_temp.id('v2')))::uuid);
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity)
                   values (pg_temp.id('v2'), 'pigment', 'Pigment', 'kg', 1) $$,
  'a designer adds an ingredient to a draft');
reset role;
select isnt(md5(private.significant_sha256(pg_temp.id('v2')))::uuid, pg_temp.id('hash1'),
  'changing the recipe changes what the expert approved, so approval must be given again');
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.set_condition_formula(pg_temp.id('v2c'), 'pigment', 1.5) $$,
  'a designer sets one condition''s own amount');
select lives_ok($$ select public.set_condition_formula(pg_temp.id('v2c'), 'resin', null) $$,
  'and clears one, back to the ingredient''s amount');
select is((select formula from public.design_conditions where id = pg_temp.id('v2c')),
  '{"pigment": 1.5}'::jsonb, 'the condition holds only its own amounts');
select throws_like($$ select public.set_condition_formula(pg_temp.id('v2c'), 'nope', 1) $$,
  '%no ingredient nope%', 'an amount must name an ingredient of the version');
select throws_like($$ select public.set_condition_formula(pg_temp.id('v2c'), 'pigment', 0) $$,
  '%above 0%', 'an amount must be above 0');
reset role;
update public.design_conditions set formula = '{"ghost": 1}' where id = pg_temp.id('v2c');
select alike(private.design_errors(pg_temp.id('v2')), '%sets an amount for ghost, which is not an ingredient%',
  'a design with an amount for a missing ingredient can''t be approved or published');

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.set_condition_formula(pg_temp.id('v2c'), 'resin', 3) $$,
  '%only Tenkara designers%', 'a manufacturer can''t change a recipe');
select is((select count(*)::int from public.formula_ingredients), 2,
  'the assigned manufacturer reads the published recipe, not the draft');
select is((select count(*)::int from public.process_steps), 2, 'and its process steps');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.formula_ingredients), 0, 'another company reads none of it');
reset role;

-- ===================== Production with charges =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('lot-ok', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "supplier_name": "Synthetic Chem Co", "material_name": "Resin", "lot_number": "046-23-1",
    "quantity": "25", "unit": "kg", "received_on": "2026-12-01", "condition": "conforming"}'));
insert into t values ('lot-bad', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "supplier_name": "Synthetic Chem Co", "material_name": "Resin", "lot_number": "046-23-2",
    "quantity": "25", "unit": "kg", "received_on": "2026-12-01", "condition": "non_conforming",
    "non_conforming_reason": "Drum dented"}'));
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
insert into t values ('lot-other', public.record_material_receipt(pg_temp.id('902.org'),
  '{"source": "tenkara", "material_name": "Resin", "lot_number": "X-1", "quantity": "1", "unit": "kg",
    "received_on": "2026-12-01", "condition": "conforming"}'));
reset role;

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  '%Resin: record the amount charged and the lot%', 'every ingredient needs a charge');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    jsonb_build_object('resin', jsonb_build_object('quantity', 12, 'receipt_id', pg_temp.id('lot-other')),
                       'water', jsonb_build_object('quantity', 5, 'lot', 'tap'))) $$,
  '%not your company%', 'a charge can''t cite another company''s receipt');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    jsonb_build_object('resin', jsonb_build_object('quantity', 12, 'receipt_id', pg_temp.id('lot-bad')),
                       'water', jsonb_build_object('quantity', 5, 'lot', 'tap'))) $$,
  '%non-conforming and Tenkara has not resolved it%', 'non-conforming material can''t be charged until Tenkara resolves it');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    '{"resin": {"quantity": 13, "lot": "L9"}, "water": {"quantity": 5, "lot": "tap"}}') $$,
  '%outside the formula amount 12 kg%', 'a charge outside the condition''s amount and tolerance needs a note');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    '{"resin": {"quantity": 12}, "water": {"quantity": 5, "lot": "tap"}}') $$,
  '%give the supplier lot%', 'a charge needs a lot');
select lives_ok($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    jsonb_build_object('resin', jsonb_build_object('quantity', 12.1, 'receipt_id', pg_temp.id('lot-ok'), 'lot', 'ignored'),
                       'water', jsonb_build_object('quantity', 7, 'lot', 'Mains water'))) $$,
  'production is logged with a charge per ingredient');
select results_eq($$ select i.key, c.formula_quantity, c.quantity, c.lot_number, c.material_receipt_id is not null
                       from public.batch_charges c join public.formula_ingredients i on i.id = c.ingredient_id
                      order by i.key $$,
  $$ values ('resin', 12::numeric, 12.1::numeric, '046-23-1', true), ('water', 5::numeric, 7::numeric, 'Mains water', false) $$,
  'charges keep the condition''s formula amount, and a receipt''s lot is the lot');
select throws_like($$ update public.batch_charges set quantity = 1 $$,
  '%permission denied%', 'a manufacturer can''t write charges directly');
insert into t select 'resin-charge', c.id from public.batch_charges c
  join public.formula_ingredients i on i.id = c.ingredient_id where i.key = 'resin';
select throws_like($$ select public.correct_batch_charge(pg_temp.id('resin-charge'), '{"quantity": 12, "lot": "L2"}', ' ') $$,
  '%reason%', 'a correction needs a reason');
select lives_ok($$ select public.correct_batch_charge(pg_temp.id('resin-charge'),
    '{"quantity": 12, "lot": "046-23-1B"}', 'Second drum of the same delivery') $$,
  'an operator corrects a charge with a reason');
select results_eq($$ select (select count(*)::int from public.batch_charges where superseded_by is null),
                            (select quality_status::text from public.runs where id = pg_temp.id('901.run')) $$,
  $$ values (2, 'pending_review') $$, 'the old charge is superseded and the run goes back to review');
select throws_like($$ select public.correct_batch_charge(pg_temp.id('resin-charge'), '{"quantity": 12, "lot": "L3"}', 'again') $$,
  '%already corrected%', 'only the latest charge can be corrected');
reset role;
select throws_like($$ update public.batch_charges set note = 'x' where id = pg_temp.id('resin-charge') $$,
  '%never changed%', 'charges are never edited, even by the database owner');

select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.batch_charges), 0, 'another company sees none of the charges');
reset role;

select * from finish();
rollback;
