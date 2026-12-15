-- Assignment-level checklist (spec: Instructions and checklist > Assignment).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '951', 'MFR-951');
select pg_temp.slice_fixture('synthetic', '952', 'MFR-952');
-- A second manufacturer on program 951, to check isolation.
select pg_temp.slice_fixture('real', '953', 'MFR-953');


select plan(10);

select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select agreement_signed || ',' || guidelines_acknowledged || ',' || equipment_calibrated || ',' || runs_verified || ',' || payment_released
             from public.assignment_checklist(pg_temp.id('951.program'))),
  'missing,missing,missing,missing,missing', 'before anything: every item is missing');
reset role;

select pg_temp.act_as(pg_temp.id('951.owner'));
select pg_temp.accept(pg_temp.id('951.agreement'));
select public.commit_run(pg_temp.id('951.run'));
select pg_temp.act_as(pg_temp.id('951.operator'));
select public.acknowledge_guidelines(pg_temp.id('951.protocol'));
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select agreement_signed from public.assignment_checklist(pg_temp.id('951.program'))), 'done', 'agreement signed');
select is((select guidelines_acknowledged from public.assignment_checklist(pg_temp.id('951.program'))), 'done',
  'guidelines acknowledged by someone in the company');
reset role;

insert into public.equipment (organization_id, name, calibration_certificate, calibration_valid_until)
values (pg_temp.id('951.org'), 'Oven thermometer', 'CAL-1', current_date + 30);
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select equipment_calibrated from public.assignment_checklist(pg_temp.id('951.program'))), 'done',
  'equipment registered and calibrated');
reset role;
insert into public.equipment (organization_id, name, calibration_certificate, calibration_valid_until)
values (pg_temp.id('951.org'), 'Old gauge', 'CAL-0', current_date - 1);
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select equipment_calibrated from public.assignment_checklist(pg_temp.id('951.program'))), 'missing',
  'one active instrument out of calibration makes it missing');
select is((select runs_verified || ',' || payment_released from public.assignment_checklist(pg_temp.id('951.program'))),
  'missing,missing', 'runs not verified, nothing paid yet');
select is((select payment_released from public.assignment_checklist(pg_temp.id('952.program'))), 'not_applicable',
  'synthetic programs never have a payment item');
reset role;

-- A manufacturer sees its own assignment only.
select pg_temp.act_as(pg_temp.id('951.owner'));
select is((select count(*)::int from public.assignment_checklist(pg_temp.id('951.program'))), 1, 'a manufacturer sees its own row');
select is((select count(*)::int from public.assignment_checklist(pg_temp.id('953.program'))), 0,
  'and nothing of another manufacturer''s program');
select pg_temp.act_as_anon();
select throws_ok($$select * from public.assignment_checklist(pg_temp.id('951.program'))$$, '42501', null,
  'signed-out visitors cannot call it');
reset role;

select * from finish();
rollback;
