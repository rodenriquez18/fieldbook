-- Timed steps and judgment calls inside a run (Sam's process protocol; ADR 0009). A step can be
-- timed and record production fields, judgment calls among them; each step is recorded once, at the
-- moment it happens, with the device's clock offset; production waits for its steps and doesn't ask
-- their values again. Steps are part of the design: locked, hashed, checked before publishing.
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

select plan(40);

-- The published version gets two judgment fields and two steps (set-up bypasses the lock).
alter table public.variables disable trigger variables_locked;
alter table public.process_steps disable trigger process_steps_locked;
insert into public.variables (protocol_version_id, key, name, role, data_type, unit, stage, sort_order)
values (pg_temp.id('901.protocol'), 'squeeze_done', 'Wet mix done (hand squeeze)', 'judgment', 'boolean', null, 'production', 10),
       (pg_temp.id('901.protocol'), 'squeeze_sure', 'How sure', 'judgment', 'integer', 'rating 1-5', 'production', 11);
update public.variables set expected_min = 1, expected_max = 5, hard_min = 1, hard_max = 5
 where protocol_version_id = pg_temp.id('901.protocol') and key = 'squeeze_sure';
insert into public.process_steps (protocol_version_id, step_number, instruction, title, timed, planned_seconds, variable_keys)
values (pg_temp.id('901.protocol'), 1, 'Dry mix the powders', 'Dry mix', true, 120, '{}'),
       (pg_temp.id('901.protocol'), 2, 'Squeeze a handful and call it', 'Hand squeeze call', false, null,
        '{temp,squeeze_done,squeeze_sure}'),
       (pg_temp.id('901.protocol'), 3, 'Clean the bowl', '', false, null, '{}');
alter table public.variables enable trigger variables_locked;
alter table public.process_steps enable trigger process_steps_locked;
insert into t select 'step1', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 1;
insert into t select 'step2', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 2;
insert into t select 'step3', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 3;
insert into t select 'other_step', gen_random_uuid();

-- ===================== Design =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ update public.process_steps set timed = false where id = pg_temp.id('step1') $$,
  '%published and locked%', 'QA-004: a published version''s steps can''t change');
insert into t values ('v2', public.create_protocol_version(pg_temp.id('901.program')));
select results_eq($$ select step_number, title, timed, planned_seconds, variable_keys from public.process_steps
                      where protocol_version_id = pg_temp.id('v2') order by step_number $$,
  $$ values (1, 'Dry mix', true, 120, '{}'::text[]), (2, 'Hand squeeze call', false, null::int, '{temp,squeeze_done,squeeze_sure}'::text[]),
            (3, '', false, null::int, '{}'::text[]) $$,
  'a new version copies each step''s title, timing and fields');
reset role;
insert into t values ('hash1', md5(private.significant_sha256(pg_temp.id('v2')))::uuid);
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ update public.process_steps set planned_seconds = 90
                   where protocol_version_id = pg_temp.id('v2') and step_number = 1 $$,
  'a designer changes a draft step''s planned time');
reset role;
select isnt(md5(private.significant_sha256(pg_temp.id('v2')))::uuid, pg_temp.id('hash1'),
  'changing a step''s timing changes what the expert approved');
select pg_temp.act_as(pg_temp.id('df_designer'));
update public.process_steps set variable_keys = '{temp,ghost,rating}'
 where protocol_version_id = pg_temp.id('v2') and step_number = 3;
reset role;
select alike(private.design_errors(pg_temp.id('v2')), '%step 3 records ghost, which is not a field of this version%',
  'a step can only record fields of its version');
select alike(private.design_errors(pg_temp.id('v2')), '%step 3 records rating, which is recorded at the observations%',
  'a step records production fields, not observation ones');
select alike(private.design_errors(pg_temp.id('v2')), '%temp is recorded at more than one step%',
  'a field is recorded at one step only');
select pg_temp.act_as(pg_temp.id('df_designer'));
update public.process_steps set variable_keys = '{}' where protocol_version_id = pg_temp.id('v2');
select is((select count(*)::int from public.design_warnings(pg_temp.id('v2')) where kind = 'judgment_without_moment'), 2,
  'judgment calls that no step records are warned about: they lose the moment of the call');
select is((select count(*)::int from public.design_warnings(pg_temp.id('901.protocol')) where kind = 'judgment_without_moment'), 0,
  'and not when a step records them');
reset role;

-- ===================== Recording =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now() - interval '3 minutes', now() - interval '1 minute', '{}', now()) $$,
  '%is planned and its steps can''t be recorded%', 'steps are recorded only on a committed run');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;

select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now() - interval '3 minutes', now() - interval '1 minute', '{}', now()) $$,
  '%run not found%', 'another company can''t record steps on this run');
reset role;

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"thickness": {"value": 100}}') $$,
  '%record these steps first: step 1 (Dry mix), step 2 (Hand squeeze call)%',
  'production waits for the timed and recording steps; a plain instruction (step 3) isn''t one');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        null, null, '{}', now()) $$,
  '%step 1: record when it started and when it finished%', 'a timed step needs its start and finish');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now(), now() - interval '1 minute', '{}', now()) $$,
  '%can''t finish before it starts%', 'a step can''t finish before it starts');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now(), now() + interval '10 minutes', '{}', now()) $$,
  '%must not be in the future%', 'a step can''t finish in the future');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now(), now(), '{}', now() + interval '2 days') $$,
  '%clock is more than a day off%', 'a device clock more than a day off is refused');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('other_step'), gen_random_uuid(),
                        now(), now(), '{}', now()) $$,
  '%step not found%', 'a step must belong to the run''s version');

-- The device's clock runs 30 s ahead of the server's.
insert into t values ('req1', gen_random_uuid());
select lives_ok($$ insert into t values ('rec1', public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'),
                     pg_temp.id('req1'), now() - interval '90 seconds', now() + interval '30 seconds', '{}',
                     now() + interval '30 seconds', 'Lumps at the start')) $$,
  'the operator records the timed step');
select is((select device_offset_ms from public.run_step_records where id = pg_temp.id('rec1')), 30000,
  'the gap between the device clock and the server clock is kept');
select is(public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), pg_temp.id('req1'),
            now() - interval '90 seconds', now() + interval '30 seconds', '{}', now() + interval '30 seconds'),
  pg_temp.id('rec1'), 'a retry of the same submission returns the same record');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step1'), gen_random_uuid(),
                        now() - interval '1 minute', now(), '{}', now()) $$,
  '%step 1 is already recorded%', 'a step is recorded once');

select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step2'), gen_random_uuid(),
                        null, now(), '{"temp": {"value": 25}, "squeeze_done": {"value": true}}', now()) $$,
  '%How sure is required%', 'a step''s fields are required as in the production log');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step2'), gen_random_uuid(),
                        null, now(), '{"temp": {"value": 25}, "squeeze_done": {"value": true}, "squeeze_sure": {"value": 7}}', now()) $$,
  '%How sure%', 'a confidence outside 1 to 5 is refused');
select lives_ok($$ insert into t values ('rec2', public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step2'),
                     gen_random_uuid(), null, now() + interval '30 seconds',
                     '{"temp": {"value": 25}, "squeeze_done": {"value": false}, "squeeze_sure": {"value": 4}}',
                     now() + interval '30 seconds')) $$,
  'the judgment call is recorded at its step: not done yet, sure 4 of 5');
select results_eq($$ select v.key, m.step_record_id = pg_temp.id('rec2'), m.recorded_at = now()
                       from public.measurements m join public.variables v on v.id = m.variable_id
                      where m.run_id = pg_temp.id('901.run') order by v.key $$,
  $$ values ('squeeze_done', true, true), ('squeeze_sure', true, true), ('temp', true, true) $$,
  'each value carries its step and the moment of the call on the server''s clock');
select is((select value_boolean from public.measurements m join public.variables v on v.id = m.variable_id
            where m.run_id = pg_temp.id('901.run') and v.key = 'squeeze_done'), false,
  'a failed call ("not done") is recorded like any other value');

-- A value can't be tied to a step that doesn't list its field, even inside one transaction.
select set_config('fieldbook.step_record', pg_temp.id('rec1')::text, true);
select lives_ok($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
    '{"thickness": {"value": 100}}') $$,
  'with its steps recorded, production is logged without asking their values again');
select set_config('fieldbook.step_record', '', true);
select is((select m.step_record_id from public.measurements m join public.variables v on v.id = m.variable_id
            where m.run_id = pg_temp.id('901.run') and v.key = 'thickness'), null::uuid,
  'a production value is not tied to a step that doesn''t record it');
select is((select count(*)::int from public.measurements m join public.variables v on v.id = m.variable_id
            where m.run_id = pg_temp.id('901.run') and v.key = 'temp'), 1,
  'a value recorded at a step is stored once');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('step3'), gen_random_uuid(),
                        null, now(), '{}', now()) $$,
  '%is produced and its steps can''t be recorded%', 'no steps after production is logged');

-- A corrected value keeps its step and its moment; a corrected production value stays unlinked.
insert into t select 'm_sure', m.id from public.measurements m join public.variables v on v.id = m.variable_id
 where m.run_id = pg_temp.id('901.run') and v.key = 'squeeze_sure';
insert into t select 'm_thick', m.id from public.measurements m join public.variables v on v.id = m.variable_id
 where m.run_id = pg_temp.id('901.run') and v.key = 'thickness';
select lives_ok($$ select public.correct_measurement(pg_temp.id('m_sure'), '{"value": 3}', 'Misread my own note') $$,
  'the operator corrects the confidence of the call, with a reason');
select results_eq($$ select m.value_number, m.step_record_id = pg_temp.id('rec2'),
                            m.recorded_at = (select recorded_at from public.measurements where id = pg_temp.id('m_sure'))
                       from public.measurements m join public.variables v on v.id = m.variable_id
                      where m.run_id = pg_temp.id('901.run') and v.key = 'squeeze_sure' and m.superseded_by is null $$,
  $$ values (3::numeric, true, true) $$,
  'the corrected value keeps the step and the moment of the call');
select lives_ok($$ select public.correct_measurement(pg_temp.id('m_thick'), '{"value": 101}', 'Second reading') $$,
  'a production value is corrected as before');
select is((select m.step_record_id from public.measurements m join public.variables v on v.id = m.variable_id
            where m.run_id = pg_temp.id('901.run') and v.key = 'thickness' and m.superseded_by is null), null::uuid,
  'and stays unlinked to any step');
reset role;

-- ===================== Records stay as sent; who reads them =====================
select throws_like($$ update public.run_step_records set note = 'edited' where id = pg_temp.id('rec1') $$,
  '%', 'a step record can''t be changed, even by the database owner');
select throws_like($$ delete from public.run_step_records where id = pg_temp.id('rec1') $$,
  '%', 'or deleted');
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ insert into public.run_step_records (run_id, step_id, device_offset_ms, request_id, recorded_by)
                      values (pg_temp.id('901.run'), pg_temp.id('step3'), 0, gen_random_uuid(), auth.uid()) $$,
  '%permission denied%', 'steps are written only through record_run_step');
select is((select count(*)::int from public.run_step_records), 2, 'the company reads its own step records');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.run_step_records), 0, 'another company reads none');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select note from public.run_step_records where id = pg_temp.id('rec1')), 'Lumps at the start',
  'Tenkara reviewers read the step records');
reset role;

select * from finish();
rollback;
