-- Sensor readings at each step, on one clock (Sam's protocol; ADR 0009). A logger file's readings
-- are read against the run's recorded steps: during each step (count, min, max, mean) and nearest
-- the moment it finished (the judgment call). The company notes how far the logger's clock was off;
-- that is audited, and refused once the run is verified. Only the run's readers see it.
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

alter table public.process_steps disable trigger process_steps_locked;
insert into public.process_steps (protocol_version_id, step_number, instruction, title, timed)
values (pg_temp.id('901.protocol'), 1, 'Wet mix', 'Wet mix', true),
       (pg_temp.id('901.protocol'), 2, 'Squeeze and call', 'Hand squeeze call', false);
alter table public.process_steps enable trigger process_steps_locked;
insert into t select 's1', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 1;
insert into t select 's2', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 2;

select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
-- Wet mix from 120 s to 60 s ago; the call 30 s ago. The phone's clock is right.
select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('s1'), gen_random_uuid(),
  now() - interval '120 seconds', now() - interval '60 seconds', '{}', now());
select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('s2'), gen_random_uuid(),
  null, now() - interval '30 seconds', '{}', now());
reset role;

-- A mixer power logger: one reading every 10 s from 150 s to 20 s ago, its value the seconds ago.
insert into public.equipment (organization_id, name) values (pg_temp.id('901.org'), 'Power logger');
insert into t select 'logger', id from public.equipment where organization_id = pg_temp.id('901.org') and name = 'Power logger';
insert into public.instrument_files (run_id, equipment_id, storage_path, file_name, mime_type, byte_size, sha256, request_id, status, received_at, parsed_at)
values (pg_temp.id('901.run'), pg_temp.id('logger'), 'x/power.csv', 'power.csv', 'text/csv', 100, repeat('0', 64), gen_random_uuid(), 'parsed', now(), now());
insert into t select 'file', id from public.instrument_files where run_id = pg_temp.id('901.run');
insert into public.measurement_series (run_id, variable_id, instrument_file_id, equipment_id, unit, reading_count, started_at, ended_at, min_value, max_value, mean_value)
select pg_temp.id('901.run'), v.id, pg_temp.id('file'), pg_temp.id('logger'), '°C', 14, now() - interval '150 seconds', now() - interval '20 seconds', 20, 150, 85
  from public.variables v where v.protocol_version_id = pg_temp.id('901.protocol') and v.key = 'temp';
insert into public.readings (series_id, read_at, value)
select ms.id, now() - make_interval(secs => g), g
  from public.measurement_series ms, generate_series(20, 150, 10) g where ms.run_id = pg_temp.id('901.run');

select pg_temp.act_as(pg_temp.id('df_reviewer'));
select results_eq($$ select step_number, variable_key, reading_count, min_value, max_value, value_at_end
                       from public.step_sensor_summary(pg_temp.id('901.run')) order by step_number $$,
  $$ values (1, 'temp', 7, 60::numeric, 120::numeric, 60::numeric), (2, 'temp', 1, 30::numeric, 30::numeric, 30::numeric) $$,
  'readings during the wet mix (7 of them), and the reading at the moment of the call');
reset role;

-- The logger ran 10 s fast: noted by the company, the readings move onto the run's clock.
select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select public.set_instrument_clock_offset(pg_temp.id('file'), 10) $$,
  '%instrument file not found%', 'another company can''t touch this file');
select is((select count(*)::int from public.step_sensor_summary(pg_temp.id('901.run'))), 0,
  'and reads nothing of it');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.set_instrument_clock_offset(pg_temp.id('file'), 100000) $$,
  '%at most a day%', 'an offset beyond a day is refused');
select lives_ok($$ select public.set_instrument_clock_offset(pg_temp.id('file'), 10) $$,
  'the operator notes that the logger ran 10 s fast');
reset role;
select is((select clock_offset_s from public.instrument_files where id = pg_temp.id('file')), 10::numeric,
  'the offset is kept on the file; the readings stay as uploaded');
select is((select count(*)::int from public.audit_log where action = 'instrument_file.clock_offset'
            and entity_id = pg_temp.id('file')::text and details ->> 'to_s' = '10'), 1, 'and the change is audited');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select results_eq($$ select step_number, reading_count, min_value, max_value, value_at_end
                       from public.step_sensor_summary(pg_temp.id('901.run')) order by step_number $$,
  $$ values (1, 7, 50::numeric, 110::numeric, 50::numeric), (2, 1, 20::numeric, 20::numeric, 20::numeric) $$,
  'with the offset, each reading counts 10 s earlier on the run''s clock');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select is((select count(*)::int from public.step_sensor_summary(pg_temp.id('901.run'))), 2,
  'the company reads its own summary');
reset role;

update public.runs set quality_status = 'verified' where id = pg_temp.id('901.run');
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.set_instrument_clock_offset(pg_temp.id('file'), 0) $$,
  '%verified: its sensor times can''t change%', 'once verified, the offset is fixed');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.set_instrument_clock_offset(pg_temp.id('file'), 0) $$,
  '%instrument file not found%', 'a Tenkara reviewer reads it but doesn''t set it');
reset role;

select * from finish();
rollback;
