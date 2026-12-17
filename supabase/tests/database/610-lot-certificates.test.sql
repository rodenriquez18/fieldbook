-- A supplier certificate on file for every lot charged (Sam's process protocol; ADR 0009). An
-- ingredient that requires it can only be charged from a lot the company recorded on receipt, with
-- its certificate of analysis uploaded. Opt-in; part of what the expert approves.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

select plan(8);

alter table public.formula_ingredients disable trigger formula_ingredients_locked;
insert into public.formula_ingredients (protocol_version_id, key, name, unit, quantity, sort_order)
values (pg_temp.id('901.protocol'), 'al_hydroxide', 'Aluminium hydroxide', 'kg', 3.6, 1),
       (pg_temp.id('901.protocol'), 'water', 'Purified water', 'kg', 2.9, 2);
insert into t select 'hash_plain', md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid;
update public.formula_ingredients set coa_required = true
 where protocol_version_id = pg_temp.id('901.protocol') and key = 'al_hydroxide';
alter table public.formula_ingredients enable trigger formula_ingredients_locked;
select isnt(md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid, pg_temp.id('hash_plain'),
  'requiring a certificate changes what the expert approves');

select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('lot', public.record_material_receipt(pg_temp.id('901.org'),
  '{"source": "supplier", "supplier_name": "Synthetic Chem Co", "material_name": "Aluminium hydroxide",
    "lot_number": "AH-1", "quantity": "25", "unit": "kg", "received_on": "2026-12-01", "condition": "conforming"}'));

select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    '{"al_hydroxide": {"quantity": 3.6, "lot": "AH-typed"}, "water": {"quantity": 2.9, "lot": "tap"}}') $$,
  '%Aluminium hydroxide: charge a received lot with its supplier certificate on file%',
  'a typed lot is refused where the certificate is required');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    jsonb_build_object('al_hydroxide', jsonb_build_object('quantity', 3.6, 'receipt_id', pg_temp.id('lot')),
                       'water', jsonb_build_object('quantity', 2.9, 'lot', 'tap'))) $$,
  '%supplier certificate on file%', 'so is a received lot without its certificate');
reset role;

-- The certificate arrives.
insert into public.material_receipt_files (receipt_id, kind, storage_path, file_name, mime_type, byte_size, sha256, received_at, uploaded_by)
values (pg_temp.id('lot'), 'coa', 'x/coa.pdf', 'coa.pdf', 'application/pdf', 10, repeat('0', 64), now(), pg_temp.id('901.operator'));
select pg_temp.act_as(pg_temp.id('901.operator'));
select lives_ok($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 25}, "thickness": {"value": 100}}',
    jsonb_build_object('al_hydroxide', jsonb_build_object('quantity', 3.6, 'receipt_id', pg_temp.id('lot')),
                       'water', jsonb_build_object('quantity', 2.9, 'lot', 'tap'))) $$,
  'with the certificate on file the charge goes through; water needs none');
reset role;
select results_eq($$ select i.key, c.lot_number, c.material_receipt_id is not null
                       from public.batch_charges c join public.formula_ingredients i on i.id = c.ingredient_id
                      order by i.key $$,
  $$ values ('al_hydroxide', 'AH-1', true), ('water', 'tap', false) $$,
  'the lot with its certificate is charged; an ingredient without the requirement keeps a typed lot');
select is((select count(*)::int from public.formula_ingredients where coa_required), 1,
  'the requirement is per ingredient');

-- A template saved before these columns existed still applies: missing keys take their defaults.
insert into public.program_templates (name, snapshot) values ('Old shape', jsonb_build_object(
  'variables', jsonb_build_array(jsonb_build_object('key', 'temp', 'name', 'Temperature', 'role', 'controlled',
                                                    'data_type', 'number', 'unit', '°C', 'stage', 'production')),
  'conditions', jsonb_build_array(jsonb_build_object('code', 'C1')),
  'sample_groups', jsonb_build_array(jsonb_build_object('name', 'Panel', 'samples_per_run', 1)),
  'observation_templates', jsonb_build_array(jsonb_build_object('day_offset', 0)),
  'formula_ingredients', jsonb_build_array(jsonb_build_object('key', 'resin', 'name', 'Resin', 'unit', 'kg', 'quantity', 1)),
  'process_steps', jsonb_build_array(jsonb_build_object('step_number', 1, 'instruction', 'Mix'))));
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.create_program('From an old template', 'synthetic',
                     (select id from public.program_templates where name = 'Old shape')) $$,
  'a template saved before newer columns existed still applies');
reset role;
select results_eq($$ select (select coa_required from public.formula_ingredients i join public.protocol_versions v on v.id = i.protocol_version_id
                              join public.programs p on p.id = v.program_id where p.name = 'From an old template'),
                            (select s.timed from public.process_steps s join public.protocol_versions v on v.id = s.protocol_version_id
                              join public.programs p on p.id = v.program_id where p.name = 'From an old template') $$,
  $$ values (false, false) $$, 'with each new column at its default');

select * from finish();
rollback;
