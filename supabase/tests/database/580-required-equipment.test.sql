-- The same equipment at every site (Sam's process protocol; ADR 0009). A step can require its
-- Tenkara-approved equipment; a company commits to runs only when its register holds that model
-- (not retired); runs allocated to a site without it are a design warning; it is part of the hash.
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

select plan(10);

insert into public.approved_equipment (name, model) values ('High-shear mixer', '65 L');
insert into t select 'mixer', id from public.approved_equipment where name = 'High-shear mixer';
insert into t select 'v0hash', md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid;

alter table public.process_steps disable trigger process_steps_locked;
select throws_like($$ insert into public.process_steps (protocol_version_id, step_number, instruction, equipment_required)
                      values (pg_temp.id('901.protocol'), 1, 'Wet mix', true) $$,
  '%process_steps_required_needs_equipment%', 'only a step on approved equipment can require it');
insert into public.process_steps (protocol_version_id, step_number, instruction, approved_equipment_id)
values (pg_temp.id('901.protocol'), 1, 'Wet mix', pg_temp.id('mixer'));
insert into t select 'plainhash', md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid;
update public.process_steps set equipment_required = true where protocol_version_id = pg_temp.id('901.protocol');
alter table public.process_steps enable trigger process_steps_locked;
select isnt(md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid, pg_temp.id('plainhash'),
  'requiring the equipment changes what the expert approves');

-- Runs of both conditions at both sites: the site without the mixer is warned about.
alter table public.design_allocations disable trigger design_allocations_locked;
insert into public.design_allocations (protocol_version_id, design_condition_id, organization_id, runs)
values (pg_temp.id('901.protocol'), pg_temp.id('901.condition'), pg_temp.id('901.org'), 1),
       (pg_temp.id('901.protocol'), pg_temp.id('901.condition'), pg_temp.id('902.org'), 1);
alter table public.design_allocations enable trigger design_allocations_locked;
select pg_temp.act_as(pg_temp.id('df_designer'));
select results_eq($$ select detail from public.design_warnings(pg_temp.id('901.protocol'))
                      where kind = 'site_lacks_equipment' order by detail $$,
  $$ values ('MFR-901 has no High-shear mixer 65 L'), ('MFR-902 has no High-shear mixer 65 L') $$,
  'the designer sees which sites lack the required equipment');
reset role;

-- ===================== Commit =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select throws_like($$ select public.commit_run(pg_temp.id('901.run')) $$,
  '%runs only on High-shear mixer 65 L%', 'a company without the mixer can''t commit to the run');
insert into t values ('mixer_a', public.save_equipment(pg_temp.id('901.org'), null,
                     jsonb_build_object('name', 'Mixer A', 'model', 'HSM-65')));
select lives_ok($$ select public.set_equipment_register(pg_temp.id('mixer_a'), 'partner', pg_temp.id('mixer')) $$,
  'the company registers its mixer and links it to the approved model');
reset role;
select is((select approved_equipment_id from public.equipment where organization_id = pg_temp.id('901.org') and name = 'Mixer A'),
  pg_temp.id('mixer'), 'the register links it to the approved model');
select pg_temp.act_as(pg_temp.id('901.owner'));
select lives_ok($$ select public.commit_run(pg_temp.id('901.run')) $$, 'with the mixer registered, the run is committed');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select results_eq($$ select detail from public.design_warnings(pg_temp.id('901.protocol'))
                      where kind = 'site_lacks_equipment' $$,
  $$ values ('MFR-902 has no High-shear mixer 65 L') $$, 'and only the other site is still warned about');
reset role;

-- A retired machine doesn't count.
insert into public.equipment (organization_id, name, approved_equipment_id, retired_at)
values (pg_temp.id('902.org'), 'Old mixer', pg_temp.id('mixer'), now());
alter table public.process_steps disable trigger process_steps_locked;
insert into public.process_steps (protocol_version_id, step_number, instruction, approved_equipment_id, equipment_required)
values (pg_temp.id('902.protocol'), 1, 'Wet mix', pg_temp.id('mixer'), true);
alter table public.process_steps enable trigger process_steps_locked;
select pg_temp.act_as(pg_temp.id('902.owner'));
select pg_temp.accept(pg_temp.id('902.agreement'));
select throws_like($$ select public.commit_run(pg_temp.id('902.run')) $$,
  '%runs only on High-shear mixer 65 L%', 'a retired mixer doesn''t count');
reset role;

-- Plain steps keep working as before.
alter table public.process_steps disable trigger process_steps_locked;
update public.process_steps set equipment_required = false where protocol_version_id = pg_temp.id('902.protocol');
alter table public.process_steps enable trigger process_steps_locked;
select pg_temp.act_as(pg_temp.id('902.owner'));
select lives_ok($$ select public.commit_run(pg_temp.id('902.run')) $$,
  'a step that only names equipment doesn''t block anyone');
reset role;

select * from finish();
rollback;
