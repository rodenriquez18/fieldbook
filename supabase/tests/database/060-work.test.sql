-- M3.3 Runs, samples, custody, observations, measurements; M3.4 evidence registration.
-- QA-006 (actual kept, deviation flagged), QA-007 (out of range kept with note, flagged),
-- QA-034 (after the late limit: unscheduled, slot unchanged), QA-041/QA-054 (terms locked at
-- commitment), QA-001 (cross-tenant) for the new tables, sample codes never reused.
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
select pg_temp.slice_fixture('real', '903', 'MFR-903');

select plan(48);

-- ===================== Commit: terms locked (QA-041, QA-054) =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.commit_run(pg_temp.id('901.run')) $$,
  '%accept the agreement%', 'a run can''t be committed before the agreement is accepted');
select public.accept_agreement(pg_temp.id('901.agreement'));
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.commit_run(pg_temp.id('901.run')) $$,
  '%company owner or a supervisor%', 'an operator can''t commit to a run');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select isnt(public.commit_run(pg_temp.id('901.run')), null, 'the company owner commits to the run');
reset role;
select results_eq($$ select stage::text, rate_minor, currency, terms_version from public.runs where id = pg_temp.id('901.run') $$,
  $$ values ('committed', 100000::bigint, 'USD', 1) $$, 'the agreement''s rate and terms are locked onto the run');
select throws_like($$ update public.runs set rate_minor = 1 where id = pg_temp.id('901.run') $$,
  '%locked terms%', 'QA-054: a committed run''s terms can''t change without a run-level amendment');

-- ===================== Production log =====================
select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(), '{}') $$,
  '%run not found%', 'QA-001: another company''s operator can''t log production on this run');
reset role;

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 26}}') $$,
  '%Thickness is required%', 'every production variable is required');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 26}, "thickness": {"value": -3, "note": "x"}}') $$,
  '%physically impossible%', 'an impossible value (negative thickness) is blocked');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 31}, "thickness": {"value": 104}}') $$,
  '%needs a short note: the actual differs from the target%', 'QA-006: an actual outside tolerance needs a note');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now(),
                        '{"temp": {"value": 26}, "thickness": {"value": "104"}}') $$,
  '%must be a number%', 'a malformed value (text for a number) is blocked');
select throws_like($$ select public.log_production(pg_temp.id('901.run'), gen_random_uuid(), now() + interval '1 day',
                        '{"temp": {"value": 26}, "thickness": {"value": 104}}') $$,
  '%must not be in the future%', 'production can''t be dated in the future');
select is(public.log_production(pg_temp.id('901.run'), '00000000-0000-4000-8000-000000000001', now(),
            '{"temp": {"value": 31, "note": "oven ran hot"}, "thickness": {"value": 170, "note": "second coat"}}'),
  pg_temp.id('901.run'), 'production is logged with a deviation and an out-of-range value, each with a note');
select is(public.log_production(pg_temp.id('901.run'), '00000000-0000-4000-8000-000000000001', now(),
            '{"temp": {"value": 31, "note": "oven ran hot"}, "thickness": {"value": 170, "note": "second coat"}}'),
  pg_temp.id('901.run'), 'a retry with the same request id is accepted');
reset role;

select is((select count(*)::int from public.measurements where run_id = pg_temp.id('901.run')), 2,
  'the retry created no duplicate measurements');
select results_eq($$ select target_value, value_number from public.measurements m join public.variables v on v.id = m.variable_id
                     where m.run_id = pg_temp.id('901.run') and v.key = 'temp' $$,
  $$ values (25::numeric, 31::numeric) $$, 'QA-006: the actual is kept beside the target');
select is((select count(*)::int from public.deviations where run_id = pg_temp.id('901.run')), 2,
  'QA-006: both actuals outside tolerance are recorded as deviations');
select results_eq($$ select kind from public.flags where run_id = pg_temp.id('901.run') order by kind $$,
  $$ values ('deviation_beyond_tolerance'), ('deviation_beyond_tolerance'), ('outside_expected_range') $$,
  'QA-006/QA-007: the deviation and the out-of-range value are flagged for review');
select results_eq($$ select stage::text, quality_status::text from public.runs where id = pg_temp.id('901.run') $$,
  $$ values ('produced', 'pending_review') $$, 'the run is produced and pending review');

-- ===================== Samples and schedule =====================
select is((select code from public.samples where run_id = pg_temp.id('901.run')), 'FB-901-R001-S01',
  'the server generates the sample code FB-{program}-R{run}-S{sample}');
select is((select count(*)::int from public.observations where run_id = pg_temp.id('901.run') and kind = 'scheduled'), 2,
  'the observation schedule is generated from the templates');
select is((select (window_end - window_start) from public.observations o join public.observation_templates ot on ot.id = o.template_id
            where o.run_id = pg_temp.id('901.run') and ot.day_offset = 0), interval '3 days',
  'the day 0 window spans day -1 to the end of day +1 in the manufacturer''s time zone');
insert into t select '901.sample', id from public.samples where run_id = pg_temp.id('901.run');
insert into t select '901.day0', o.id from public.observations o join public.observation_templates ot on ot.id = o.template_id
  where o.run_id = pg_temp.id('901.run') and ot.day_offset = 0;
insert into t select '901.day7', o.id from public.observations o join public.observation_templates ot on ot.id = o.template_id
  where o.run_id = pg_temp.id('901.run') and ot.day_offset = 7;
select throws_like($$ update public.samples set code = 'FB-901-R001-S02' where id = pg_temp.id('901.sample') $$,
  '%never change%', 'a sample code never changes');
select throws_like($$ delete from public.samples where id = pg_temp.id('901.sample') $$,
  '%append-only%', 'samples are never deleted, so codes are never reused');
select throws_like($$ update public.measurements set value_number = 25 where run_id = pg_temp.id('901.run') $$,
  '%append-only%', 'a recorded value is never overwritten');

-- ===================== Scanning =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.submit_observation(pg_temp.id('901.day0'), gen_random_uuid(), 'camera', '{"blistering": {"value": false}, "rating": {"value": 5}}') $$,
  '%not active%', 'an observation can''t be submitted before the label is scanned');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select * from public.scan_sample('FB-901-R001-S01', 'camera') $$,
  '%no sample with that ID%', 'QA-001: another company''s sample looks unknown');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select results_eq($$ select sample_code, open_observation_id from public.scan_sample('fb-901-r001-s01', 'typed') $$,
  $$ select 'FB-901-R001-S01', pg_temp.id('901.day0') $$, 'a scan finds the sample and opens the observation due now');
reset role;
select is((select status::text from public.samples where id = pg_temp.id('901.sample')), 'active', 'the first scan activates the sample');
select ok(exists (select 1 from public.flags where sample_id = pg_temp.id('901.sample') and kind = 'typed_sample_id'),
  'a typed sample ID is flagged for review');
select is((select count(*)::int from public.custody_events where sample_id = pg_temp.id('901.sample')), 2,
  'custody records creation and labelling');

-- ===================== Evidence and the day 0 observation =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.submit_observation(pg_temp.id('901.day0'), gen_random_uuid(), 'camera',
                        '{"blistering": {"value": false}, "rating": {"value": 5}}') $$,
  '%required photo%', 'a photo-required observation needs a received photo');
select throws_like($$ select * from public.register_evidence(gen_random_uuid(), pg_temp.id('901.run'), pg_temp.id('901.sample'),
                        pg_temp.id('901.day0'), 'photo', 'image/jpeg', 2000000, repeat('a', 64), 2000, 1500, 'in_app',
                        '{"brightness": 30, "dark_share": 0.2, "bright_share": 0, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test') $$,
  '%quality check (exposure, crushed_shadows)%', 'a dark photo is refused without a reason');
select lives_ok($$ insert into t select '901.photo0', evidence_id from public.register_evidence('00000000-0000-4000-8000-000000000010',
                     pg_temp.id('901.run'), pg_temp.id('901.sample'), pg_temp.id('901.day0'), 'photo', 'image/jpeg', 2000000,
                     repeat('b', 64), 2000, 1500, 'in_app',
                     '{"brightness": 120, "dark_share": 0.01, "bright_share": 0.01, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test') $$,
  'a good photo is registered');
select throws_like($$ select public.confirm_evidence(pg_temp.id('901.photo0')) $$,
  '%has not arrived%', 'a photo is not received until its file is stored');
reset role;
select pg_temp.fake_upload(pg_temp.id('901.photo0'));
select pg_temp.act_as(pg_temp.id('901.operator'));
select isnt(public.confirm_evidence(pg_temp.id('901.photo0')), null, 'the stored photo is confirmed as received');
select isnt(public.submit_observation(pg_temp.id('901.day0'), '00000000-0000-4000-8000-000000000020', 'camera',
              '{"blistering": {"value": false}, "rating": {"value": 5}}'), null, 'day 0 is submitted');
select throws_like($$ select public.submit_observation(pg_temp.id('901.day7'), gen_random_uuid(), 'camera',
                        '{"blistering": {"value": true}, "rating": {"value": 2}}') $$,
  '%not due yet%', 'day 7 can''t be submitted on day 0');
reset role;
select ok(exists (select 1 from public.jobs where idempotency_key = 'evidence.process:' || pg_temp.id('901.photo0')),
  'a received photo queues verification and derivatives');
select is((select status::text from public.observations where id = pg_temp.id('901.day0')), 'submitted', 'day 0 is received');

-- ===================== QA-034: after the late limit =====================
update public.observations set window_start = window_start - interval '20 days', window_end = window_end - interval '20 days',
  late_until = late_until - interval '20 days' where id = pg_temp.id('901.day7');
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.submit_observation(pg_temp.id('901.day7'), gen_random_uuid(), 'camera',
                        '{"blistering": {"value": true}, "rating": {"value": 2}}') $$,
  '%late limit has passed%', 'QA-034: a scheduled observation after the late limit is refused');
select isnt(public.record_unscheduled_observation(pg_temp.id('901.sample'), gen_random_uuid(), 'camera',
              '{"blistering": {"value": true}}', 'checked on day 18'), null, 'QA-034: it is kept as an unscheduled observation');
reset role;
select is((select status::text from public.observations where id = pg_temp.id('901.day7')), 'scheduled',
  'QA-034: the missed slot is unchanged by the unscheduled observation');

-- ===================== Cross-tenant reads (QA-001) =====================
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.runs where program_id = pg_temp.id('901.program')), 0, 'QA-001: no other company''s runs');
select is((select count(*)::int from public.samples), 0, 'QA-001: no other company''s samples');
select is((select count(*)::int from public.measurements) + (select count(*)::int from public.observations)
          + (select count(*)::int from public.evidence), 0, 'QA-001: no other company''s observations, measurements or evidence');
select is((select count(*)::int from public.flags), 0, 'flags are for Datafield staff only');
reset role;

-- ===================== Synthetic time simulation =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.simulate_days_passing(pg_temp.id('901.run'), 7) $$,
  '%only Datafield designers%', 'an operator can''t simulate time');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.simulate_days_passing(pg_temp.id('903.run'), 7) $$,
  '%only be simulated on synthetic programs%', 'time is never simulated on a real program');
reset role;

select * from finish();
rollback;
