-- M9 Measurements and instruments (database).
-- QA-028 (an instrument file with a temperature spike is flagged as an excursion against the
-- target), QA-047 (a calibration that expires during an active program flags affected
-- measurements and pauses new runs), equipment named on measurements, column mappings.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '991', 'MFR-991');
select pg_temp.slice_fixture('synthetic', '992', 'MFR-992');
select pg_temp.slice_fixture('synthetic', '993', 'MFR-993');

-- Equipment: 991 a mixer logger (no calibration record) and an expired thermometer; 992 and 993 a
-- calibrated thermometer each, with a calibration item on their qualification.
insert into public.equipment (organization_id, name, calibration_certificate, calibration_valid_until)
values (pg_temp.id('991.org'), 'Mixer logger', '', null),
       (pg_temp.id('991.org'), 'Old thermometer', 'CERT-OLD', current_date - 30),
       (pg_temp.id('992.org'), 'Thermometer 992', 'CERT-992', current_date + 30),
       (pg_temp.id('993.org'), 'Thermometer 993', 'CERT-993', current_date + 30);
insert into t select 'eq.' || name, id from public.equipment;
insert into public.qualification_items (qualification_id, label, kind, status, requirement)
select pg_temp.id(p || '.qualification'), 'Calibration records verified', 'hard_blocker', 'passed', 'calibration'
  from unnest(array['992', '993']) p;
create function pg_temp.cal_item(p text) returns text language sql stable as $$
  select status::text from public.qualification_items
   where qualification_id = pg_temp.id(p || '.qualification') and requirement = 'calibration';
$$;
create function pg_temp.q(p text) returns text language sql stable as $$
  select status::text from public.program_qualifications where id = pg_temp.id(p || '.qualification');
$$;

-- 991 and 992 accept, commit and produce; 993 accepts and commits only.
do $$
declare p text;
begin
  foreach p in array array['991', '992', '993'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform pg_temp.accept(pg_temp.id(p || '.agreement'));
    perform public.commit_run(pg_temp.id(p || '.run'));
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p || '.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('992.operator'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.log_production(pg_temp.id('992.run'), gen_random_uuid(), now() - interval '1 hour',
    jsonb_build_object('temp', jsonb_build_object('value', 25, 'equipment_id', pg_temp.id('eq.Thermometer 992')),
                       'thickness', jsonb_build_object('value', 100)));
end $$;
reset role;

-- 991's protocol requires the instrument for temperature (test only: unlock to set the config).
alter table public.variables disable trigger variables_locked;
update public.variables set config = config || '{"requires_equipment": true}'
 where protocol_version_id = pg_temp.id('991.protocol') and key = 'temp';
alter table public.variables enable trigger variables_locked;

select plan(43);

-- ===================== Measurements name their instrument =====================
select pg_temp.act_as(pg_temp.id('991.operator'));
select throws_like($$ select public.log_production(pg_temp.id('991.run'), gen_random_uuid(), now() - interval '1 hour',
                        '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  '%Temperature needs the instrument it was measured with%', 'a variable that requires an instrument refuses a value without one');
select throws_like($$ select public.log_production(pg_temp.id('991.run'), gen_random_uuid(), now() - interval '1 hour',
                        jsonb_build_object('temp', jsonb_build_object('value', 25, 'equipment_id', pg_temp.id('eq.Thermometer 992')),
                                           'thickness', jsonb_build_object('value', 100))) $$,
  '%not in this company''s equipment register%', 'another company''s instrument is refused');
select lives_ok($$ select public.log_production(pg_temp.id('991.run'), gen_random_uuid(), now() - interval '1 hour',
                     jsonb_build_object('temp', jsonb_build_object('value', 25, 'equipment_id', pg_temp.id('eq.Old thermometer')),
                                        'thickness', jsonb_build_object('value', 100))) $$,
  'a value read from an instrument with an expired calibration is accepted');
reset role;
select results_eq($$ select m.equipment_id, m.equipment_calibrated from public.measurements m
                      join public.variables v on v.id = m.variable_id
                     where m.run_id = pg_temp.id('991.run') and v.key = 'temp' $$,
  $$ values (pg_temp.id('eq.Old thermometer'), false) $$, 'the measurement records the instrument and that it was not calibrated');
select is((select detail from public.flags where run_id = pg_temp.id('991.run') and kind = 'calibration_expired'),
  format('Temperature: Old thermometer calibration expired %s', current_date - 30),
  'and it is flagged for review (accepted and flagged)');
select results_eq($$ select m.equipment_calibrated from public.measurements m join public.variables v on v.id = m.variable_id
                     where m.run_id = pg_temp.id('992.run') and v.key = 'temp' $$,
  $$ values (true) $$, 'a calibrated instrument is recorded as calibrated');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('992.run') and kind = 'calibration_expired'), 0,
  'and is not flagged');

-- ===================== Calibration records =====================
select pg_temp.act_as(pg_temp.id('992.operator'));
select throws_like($$ select public.record_calibration(pg_temp.id('eq.Thermometer 992'), current_date, current_date + 365, 'CERT-NEW') $$,
  '%equipment not found%', 'an operator cannot record calibrations');
select pg_temp.act_as(pg_temp.id('991.owner'));
select throws_like($$ select public.record_calibration(pg_temp.id('eq.Thermometer 992'), current_date, current_date + 365, 'CERT-NEW') $$,
  '%equipment not found%', 'another company''s owner cannot either');
select throws_like($$ select public.record_calibration(pg_temp.id('eq.Mixer logger'), current_date + 1, current_date + 365, 'C') $$,
  '%not in the future%', 'a calibration date in the future is refused');
select lives_ok($$ select public.record_calibration(pg_temp.id('eq.Mixer logger'), current_date - 1, current_date + 365, 'CERT-MIX-1') $$,
  'the company owner records a calibration');
reset role;
select results_eq($$ select calibration_certificate, calibration_valid_until from public.equipment where id = pg_temp.id('eq.Mixer logger') $$,
  $$ values ('CERT-MIX-1', current_date + 365) $$, 'the register shows the latest certificate and due date');
select throws_like($$ update public.calibrations set certificate = 'X' $$, '%append-only%', 'calibration records are append-only');

-- ===================== QA-047: calibration expires during an active program =====================
-- Time passes: 992's thermometer turns out to have expired 3 days ago, before today's production
-- measurement was taken; 993's expired yesterday.
update public.equipment set calibration_valid_until = current_date - 3 where id = pg_temp.id('eq.Thermometer 992');
update public.equipment set calibration_valid_until = current_date - 1 where id = pg_temp.id('eq.Thermometer 993');
-- The direct updates above re-check qualifications (as the record changed); reset them to the
-- state before the sweep, as if the dates had simply passed.
update public.qualification_items set status = 'passed', note = '' where requirement = 'calibration';
update public.program_qualifications set status = 'passed', decided_at = now()
 where id in (pg_temp.id('992.qualification'), pg_temp.id('993.qualification'));

select pg_temp.act_as(pg_temp.id('992.owner'));
select throws_like($$ select public.sweep_calibrations() $$, '%permission denied%', 'only the worker sweeps calibrations');
reset role;
set local role service_role;
select is(public.sweep_calibrations(), 3, 'the worker handles each newly expired instrument');
select is(public.sweep_calibrations(), 0, 'a second sweep changes nothing');
reset role;
select is(pg_temp.cal_item('992'), 'open', 'QA-047: the calibration item reopens');
select is(pg_temp.q('993'), 'in_progress', 'QA-047: the qualification is no longer passed');
select is((select detail from public.flags f join public.measurements m on m.id = f.measurement_id
            where f.run_id = pg_temp.id('992.run') and f.kind = 'calibration_expired'),
  format('Temperature: Thermometer 992 calibration expired %s', current_date - 3),
  'QA-047: the measurement taken after the expiry is flagged');
select pg_temp.act_as(pg_temp.id('993.operator'));
select throws_like($$ select public.log_production(pg_temp.id('993.run'), gen_random_uuid(), now() - interval '1 hour',
                        '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  '%new runs are paused%', 'QA-047: new runs pause (production cannot start)');
-- Re-calibrating fixes the record; the run can go ahead.
select pg_temp.act_as(pg_temp.id('993.owner'));
select lives_ok($$ select public.record_calibration(pg_temp.id('eq.Thermometer 993'), current_date, current_date + 365, 'CERT-993-B') $$,
  'the owner records the new calibration');
reset role;
select is(pg_temp.q('993'), 'passed', 'the qualification passes again');
select pg_temp.act_as(pg_temp.id('993.operator'));
select lives_ok($$ select public.log_production(pg_temp.id('993.run'), gen_random_uuid(), now() - interval '1 hour',
                     '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  'and production can start');

-- ===================== QA-028: instrument files, mappings and excursions =====================
select pg_temp.act_as(pg_temp.id('991.operator'));
select throws_like($$ select * from public.register_instrument_file(pg_temp.id('991.run'), gen_random_uuid(),
                        pg_temp.id('eq.Thermometer 992'), 'mixer.csv', 'text/csv', 120, repeat('a', 64)) $$,
  '%equipment register%', 'a file must come from this company''s own instrument');
insert into t select 'file1', id from public.register_instrument_file(pg_temp.id('991.run'), '00000000-0000-4000-8000-000000000991',
  pg_temp.id('eq.Mixer logger'), 'mixer.csv', 'text/csv', 120, repeat('a', 64));
insert into t select 'file2', id from public.register_instrument_file(pg_temp.id('991.run'), gen_random_uuid(),
  pg_temp.id('eq.Mixer logger'), 'tampered.csv', 'text/csv', 120, repeat('b', 64));
select throws_like($$ select public.confirm_instrument_file(pg_temp.id('file1')) $$, '%not arrived%',
  'a file is not confirmed before it is stored');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'instrument-files', storage_path, jsonb_build_object('size', byte_size) from public.instrument_files;
select pg_temp.act_as(pg_temp.id('991.operator'));
select lives_ok($$ select public.confirm_instrument_file(pg_temp.id('file1')); select public.confirm_instrument_file(pg_temp.id('file2')) $$,
  'the operator confirms the uploads');
reset role;
select is((select count(*)::int from public.jobs where type = 'instrument.parse'), 2, 'each file is queued for parsing');

set local role service_role;
select is(public.instrument_parse_context(pg_temp.id('file1')) -> 'mapping', 'null'::jsonb, 'no mapping yet for this instrument');
select is(public.record_instrument_parse(pg_temp.id('file1'), repeat('a', 64), '{"status": "needs_mapping", "columns": ["Time", "Temp (C)", "Wet film (um)"]}'), 0,
  'the worker reports the columns it found');
reset role;
select results_eq($$ select status::text, status_detail from public.instrument_files where id = pg_temp.id('file1') $$,
  $$ values ('needs_mapping', 'Columns found: Time, Temp (C), Wet film (um)') $$, 'the file waits for a designer to map its columns');

select pg_temp.act_as(pg_temp.id('991.operator'));
select throws_like($$ select public.save_instrument_mapping(pg_temp.id('991.program'), pg_temp.id('eq.Mixer logger'), 'Time',
                        '[{"column": "Temp (C)", "variable_key": "temp"}]') $$,
  '%only Datafield designers%', 'an operator cannot map columns');
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.save_instrument_mapping(pg_temp.id('991.program'), pg_temp.id('eq.Mixer logger'), 'Time',
                        '[{"column": "Temp (C)", "variable_key": "blistering"}]') $$,
  '%numeric variable%', 'a column must map to a numeric variable');
select lives_ok($$ select public.save_instrument_mapping(pg_temp.id('991.program'), pg_temp.id('eq.Mixer logger'), 'Time',
                     '[{"column": "Temp (C)", "variable_key": "temp"}, {"column": "Wet film (um)", "variable_key": "thickness"}]') $$,
  'a designer maps the columns');
reset role;
select results_eq($$ select status::text, (select count(*)::int from public.jobs where type = 'instrument.parse') from public.instrument_files
                     where id = pg_temp.id('file1') $$,
  $$ values ('received', 3) $$, 'the waiting file is queued again, and the mapping is kept for next time');

-- The mixer log: temperature at the 25 °C target (tolerance 2) with a 5-minute spike to 30 °C;
-- thickness within 100 ± 10 throughout.
set local role service_role;
select is(public.record_instrument_parse(pg_temp.id('file1'), repeat('a', 64), $j${"status": "parsed", "series": [
  {"variable_key": "temp", "readings": [["2026-12-14T08:00:00Z", 25], ["2026-12-14T08:05:00Z", 25.5],
     ["2026-12-14T08:10:00Z", 30], ["2026-12-14T08:15:00Z", 25], ["2026-12-14T08:20:00Z", 25]]},
  {"variable_key": "thickness", "readings": [["2026-12-14T08:00:00Z", 100], ["2026-12-14T08:20:00Z", 105]]}]}$j$), 2,
  'the worker stores two series');
reset role;
select results_eq($$ select reading_count, min_value, max_value, mean_value, seconds_outside_tolerance, peak_deviation, target_value
                      from public.measurement_series ms join public.variables v on v.id = ms.variable_id
                     where ms.instrument_file_id = pg_temp.id('file1') and v.key = 'temp' $$,
  $$ values (5, 25::numeric, 30::numeric, 26.1::numeric, 300::numeric, 5::numeric, 25::numeric) $$,
  'QA-028: the series is summarised (min, max, mean, time outside tolerance)');
select is((select detail from public.flags where kind = 'instrument_excursion' and run_id = pg_temp.id('991.run')),
  'Temperature outside 25 ± 2 °C for 5.0 min (peak 30 °C) in mixer.csv',
  'QA-028: the spike is flagged as an excursion against the target');
select is((select count(*)::int from public.flags where kind = 'instrument_excursion'), 1,
  'a series that stays within tolerance is not flagged');
select throws_like($$ update public.readings set value = 25 $$, '%append-only%', 'readings are never changed');

set local role service_role;
select is(public.record_instrument_parse(pg_temp.id('file2'), repeat('c', 64), '{"status": "parsed", "series": []}'), 0,
  'a stored file that does not match its checksum is not parsed');
reset role;
select results_eq($$ select status::text, (select count(*)::int from public.flags where kind = 'checksum_mismatch')
                      from public.instrument_files where id = pg_temp.id('file2') $$,
  $$ values ('failed', 1) $$, 'it fails and is flagged');

-- ===================== Security =====================
select pg_temp.act_as(pg_temp.id('991.operator'));
select throws_like($$ select public.record_instrument_parse(pg_temp.id('file1'), repeat('a', 64), '{"status": "failed"}') $$,
  '%permission denied%', 'only the worker records parse results');
select pg_temp.act_as(pg_temp.id('992.operator'));
select is((select count(*)::int from public.instrument_files) + (select count(*)::int from public.measurement_series)
          + (select count(*)::int from public.readings) + (select count(*)::int from public.instrument_mappings),
  0, 'another company sees none of these files, series, readings or mappings');

select * from finish();
rollback;
