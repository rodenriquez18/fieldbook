-- An equipment check before the first paid batch (ADR 0009): a program option. While it is on, a
-- company logs production only after a passed check: every machine scanned, calibrated and reading,
-- every required approved machine among them, the phone's clock within 2 minutes. Failed checks are
-- kept with what failed; checks are append-only and read by the company and Tenkara only.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '906', 'MFR-906');
select pg_temp.slice_fixture('synthetic', '907', 'MFR-907');

create function pg_temp.device_at(p_seconds int) returns void language sql as $$
  select set_config('request.headers',
    json_build_object('x-device-now', to_char((now() + make_interval(secs => p_seconds)) at time zone 'utc',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, true);
$$;
grant execute on function pg_temp.device_at(int) to authenticated;
create function pg_temp.code(p text) returns text language sql stable as $$
  select label_code from public.equipment where id = pg_temp.id(p) $$;
grant execute on function pg_temp.code(text) to authenticated;

-- A step requires the approved mixer; the company has the mixer and a Tenkara logger.
insert into public.approved_equipment (name, model) values ('High-shear mixer', '65 L');
insert into t select 'mixer', id from public.approved_equipment where name = 'High-shear mixer';
alter table public.process_steps disable trigger process_steps_locked;
insert into public.process_steps (protocol_version_id, step_number, instruction, approved_equipment_id, equipment_required)
values (pg_temp.id('906.protocol'), 1, 'Wet mix', pg_temp.id('mixer'), true);
alter table public.process_steps enable trigger process_steps_locked;
insert into public.equipment (organization_id, name, model, approved_equipment_id, calibration_certificate, calibration_valid_until)
values (pg_temp.id('906.org'), 'Mixer A', 'HSM-65', pg_temp.id('mixer'), 'CAL-1', current_date + 30);
insert into t select 'mixer_a', id from public.equipment where name = 'Mixer A';
insert into public.equipment (organization_id, name, model, owner)
values (pg_temp.id('906.org'), 'Bowl logger', 'TL-20', 'tenkara');
insert into t select 'logger', id from public.equipment where name = 'Bowl logger';
insert into public.equipment (organization_id, name) values (pg_temp.id('907.org'), 'Their probe');
insert into t select 'theirs', id from public.equipment where name = 'Their probe';

select pg_temp.act_as(pg_temp.id('906.owner'));
select pg_temp.accept(pg_temp.id('906.agreement'));
select public.commit_run(pg_temp.id('906.run'));
reset role;

select plan(16);

-- ===================== The option =====================
select pg_temp.act_as(pg_temp.id('906.owner'));
select throws_like($$ select public.set_equipment_check_required(pg_temp.id('906.program'), true) $$,
  '%only Datafield designers%', 'a company can''t turn the check on or off');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.set_equipment_check_required(pg_temp.id('906.program'), true) $$,
  'a designer turns the check on for the program');
reset role;

-- ===================== Production waits for a passed check =====================
select pg_temp.act_as(pg_temp.id('906.operator'));
select public.acknowledge_guidelines(pg_temp.id('906.protocol'));
select throws_like($$ select public.log_production(pg_temp.id('906.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  '%passed equipment check before the first batch%', 'no production before a passed equipment check');

-- Refused outright: another company's machine, nothing scanned.
select throws_like($$ select public.record_equipment_check(pg_temp.id('906.run'),
                        jsonb_build_array(jsonb_build_object('code', pg_temp.code('theirs'), 'reading_ok', true))) $$,
  '%no equipment with code%', 'QA-001: another company''s machine can''t be in the check');
select throws_like($$ select public.record_equipment_check(pg_temp.id('906.run'), '[]') $$,
  '%at least one machine%', 'a check scans at least one machine');

-- A failed check: the logger is not calibrated, the mixer not scanned, the phone 5 minutes off.
select pg_temp.device_at(300);
insert into t select 'fail', public.record_equipment_check(pg_temp.id('906.run'),
  jsonb_build_array(jsonb_build_object('code', lower(pg_temp.code('logger')), 'method', 'camera', 'reading_ok', true)),
  'first try');
reset role;
select is((select passed from public.equipment_checks where id = pg_temp.id('fail')), false, 'the check fails');
select results_eq($$ select x ->> 'kind' from public.equipment_checks c, jsonb_array_elements(c.problems) x
                      where c.id = pg_temp.id('fail') order by 1 $$,
  $$ values ('missing'), ('not_calibrated'), ('phone_clock') $$,
  'it keeps what failed: the uncalibrated logger, the missing mixer, the phone clock');
select is((select device_offset_ms from public.equipment_checks where id = pg_temp.id('fail')), 300000,
  'it keeps the phone''s clock gap');
select pg_temp.act_as(pg_temp.id('906.operator'));
select throws_like($$ select public.log_production(pg_temp.id('906.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  '%passed equipment check%', 'a failed check doesn''t open production');
reset role;

-- The company calibrates the logger, fixes the phone's clock and checks again: it passes.
update public.equipment set calibration_certificate = 'CAL-2', calibration_valid_until = current_date + 90
 where id = pg_temp.id('logger');
select pg_temp.act_as(pg_temp.id('906.operator'));
select pg_temp.device_at(3);
insert into t select 'pass', public.record_equipment_check(pg_temp.id('906.run'),
  jsonb_build_array(jsonb_build_object('code', pg_temp.code('logger'), 'method', 'camera', 'reading_ok', true),
                    jsonb_build_object('code', pg_temp.code('mixer_a'), 'method', 'typed', 'reading_ok', true)));
reset role;
select results_eq($$ select passed, problems from public.equipment_checks where id = pg_temp.id('pass') $$,
  $$ values (true, '[]'::jsonb) $$, 'the second check passes');
select is((select count(*)::int from public.equipment_check_items where check_id = pg_temp.id('pass')), 2,
  'both machines are on the check');
select pg_temp.act_as(pg_temp.id('906.operator'));
select lives_ok($$ select public.log_production(pg_temp.id('906.run'), gen_random_uuid(), now(),
                     '{"temp": {"value": 25}, "thickness": {"value": 100}}') $$,
  'with a passed check, production is logged');
reset role;

-- ===================== Reading and keeping =====================
select pg_temp.act_as(pg_temp.id('907.owner'));
select is((select count(*)::int from public.equipment_checks), 0, 'QA-001: another company sees no checks');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.equipment_checks where program_id = pg_temp.id('906.program')), 2,
  'Tenkara sees both checks, the failed one included');
reset role;
select throws_like($$ update public.equipment_checks set passed = true, problems = '[]' where id = pg_temp.id('fail') $$,
  '%append-only%', 'a failed check is never rewritten as passed');
select pg_temp.act_as(pg_temp.id('906.owner'));
select throws_like($$ insert into public.equipment_checks (program_id, organization_id, run_id, recorded_by, passed)
                      values (pg_temp.id('906.program'), pg_temp.id('906.org'), pg_temp.id('906.run'), auth.uid(), true) $$,
  '%permission denied%', 'a company can''t write a passed check directly');
reset role;

select * from finish();
rollback;
