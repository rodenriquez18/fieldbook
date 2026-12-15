-- Equipment serial numbers and calibration certificate files (spec: Measurements and instruments >
-- Equipment register).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '941', 'MFR-941');
select pg_temp.slice_fixture('real', '942', 'MFR-942');

select plan(12);

select pg_temp.act_as(pg_temp.id('941.owner'));
insert into t select 'eq', public.save_equipment(pg_temp.id('941.org'), null,
  '{"name": "Oven thermometer", "model": "T-100", "serial_number": " SN-0042 "}');
select is((select serial_number from public.equipment where id = pg_temp.id('eq')), 'SN-0042', 'the serial number is kept, trimmed');
select lives_ok($$select public.save_equipment(pg_temp.id('941.org'), pg_temp.id('eq'), '{"serial_number": "SN-0043"}')$$,
  'and can be corrected');
insert into t select 'cal', public.record_calibration(pg_temp.id('eq'), current_date - 1, current_date + 365, 'CAL-2026-17');
reset role;

select pg_temp.act_as(pg_temp.id('941.operator'));
select throws_ok($$select public.register_calibration_certificate(pg_temp.id('cal'), 'c.pdf', 'application/pdf', 100, repeat('a', 64))$$,
  'P0002', 'calibration not found', 'an operator does not attach certificates');
select pg_temp.act_as(pg_temp.id('942.owner'));
select throws_ok($$select public.register_calibration_certificate(pg_temp.id('cal'), 'c.pdf', 'application/pdf', 100, repeat('a', 64))$$,
  'P0002', 'calibration not found', 'another company cannot attach one');
select is((select count(*)::int from public.calibrations where id = pg_temp.id('cal')), 0, 'or see the calibration');

select pg_temp.act_as(pg_temp.id('941.owner'));
select throws_ok($$select public.register_calibration_certificate(pg_temp.id('cal'), 'c.exe', 'application/x-msdownload', 100, repeat('a', 64))$$,
  '23514', 'upload a PDF, JPEG or PNG', 'only PDF, JPEG or PNG');
select ok(public.register_calibration_certificate(pg_temp.id('cal'), 'cal-2026-17.pdf', 'application/pdf', 1234, repeat('a', 64))
  like pg_temp.id('eq')::text || '/%', 'the file goes under the equipment, at a random path');
select throws_ok($$select public.confirm_calibration_certificate(pg_temp.id('cal'))$$, 'P0001', 'the file has not arrived yet',
  'not confirmed before it arrives');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'calibration-certificates', certificate_path, '{"size": 1234}' from public.calibrations where id = pg_temp.id('cal');
select pg_temp.act_as(pg_temp.id('941.owner'));
select isnt(public.confirm_calibration_certificate(pg_temp.id('cal')), null, 'confirmed once stored at the right size');
select throws_ok($$select public.register_calibration_certificate(pg_temp.id('cal'), 'other.pdf', 'application/pdf', 10, repeat('b', 64))$$,
  'P0001', 'this calibration already has its certificate file', 'a confirmed certificate can''t be replaced');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select certificate_file_name from public.calibrations where id = pg_temp.id('cal')), 'cal-2026-17.pdf',
  'Datafield staff see the certificate record');
reset role;
select throws_ok($$update public.calibrations set valid_until = valid_until + 30 where id = pg_temp.id('cal')$$, 'P0001',
  'calibrations is append-only', 'the calibration record itself still can''t change');

select * from finish();
rollback;
