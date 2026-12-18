-- The sensor kit on a run (ADR 0009): every machine has a server-set QR label code; the company
-- scans its kit onto a run, which keeps whether each machine was calibrated then; only its own,
-- unretired machines, between commitment and verification; read by the run's readers only.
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

select plan(11);

insert into public.equipment (organization_id, name, owner, calibration_certificate, calibration_valid_until)
values (pg_temp.id('901.org'), 'Power logger', 'tenkara', 'CAL-1', current_date + 30),
       (pg_temp.id('901.org'), 'Bowl probe', 'tenkara', '', null),
       (pg_temp.id('902.org'), 'Their probe', 'partner', '', null);
insert into public.equipment (organization_id, name, retired_at) values (pg_temp.id('901.org'), 'Old logger', now());
insert into t select name, id from (select replace(lower(name), ' ', '_') as name, id from public.equipment) x;
select ok((select bool_and(label_code ~ '^EQ-[0-9A-F]{8}$') from public.equipment), 'every machine gets a QR label code');
update public.equipment set label_code = 'EQ-00000000' where name = 'Power logger';
select isnt((select label_code from public.equipment where name = 'Power logger'), 'EQ-00000000',
  'and nobody changes it: an update keeps the code as set');
create function pg_temp.code(n text) returns text language sql as $$ select label_code from public.equipment where name = n $$;

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.attach_run_equipment(pg_temp.id('901.run'), pg_temp.code('Power logger'), 'camera') $$,
  '%between commitment and verification%', 'nothing goes on a planned run');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select lives_ok($$ select public.attach_run_equipment(pg_temp.id('901.run'), pg_temp.code('Power logger'), 'camera') $$,
  'the operator scans the power logger onto the run');
select lives_ok($$ select public.attach_run_equipment(pg_temp.id('901.run'), lower(' ' || pg_temp.code('Bowl probe')), 'typed') $$,
  'and types the probe''s code (any case, spaces trimmed)');
select lives_ok($$ select public.attach_run_equipment(pg_temp.id('901.run'), pg_temp.code('Power logger'), 'camera') $$,
  'a second scan of the same machine changes nothing');
select throws_like($$ select public.attach_run_equipment(pg_temp.id('901.run'), pg_temp.code('Their probe'), 'camera') $$,
  '%no equipment with code%in your company''s register%', 'another company''s machine is refused');
select throws_like($$ select public.attach_run_equipment(pg_temp.id('901.run'), pg_temp.code('Old logger'), 'camera') $$,
  '%is retired%', 'a retired machine is refused');
reset role;
select results_eq($$ select e.name, re.scan_method::text, re.calibrated from public.run_equipment re
                       join public.equipment e on e.id = re.equipment_id order by e.name $$,
  $$ values ('Bowl probe', 'typed', false), ('Power logger', 'camera', true) $$,
  'the run keeps each machine, how it was scanned and whether it was calibrated then');

select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.run_equipment), 0, 'another company reads none of it');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.run_equipment), 2, 'Tenkara reviewers read it');
reset role;

select * from finish();
rollback;
