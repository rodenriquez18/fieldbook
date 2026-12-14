-- M6 Runs, samples and operator forms (database).
-- QA-008 (another run's sample caught before anything is recorded), QA-009 (a split sample's
-- children keep their own history), QA-048 (a destroyed sample's later observations are Not
-- applicable, with the reason), custody, label reprints, incidents, reassignment, device backlog.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '961', 'MFR-961');
select pg_temp.slice_fixture('synthetic', '962', 'MFR-962');

-- A second run for the same manufacturer, and a supervisor.
do $$
declare v uuid;
begin
  insert into public.runs (program_id, protocol_version_id, design_condition_id, assignment_id, run_number)
  values (pg_temp.id('961.program'), pg_temp.id('961.protocol'), pg_temp.id('961.condition'), pg_temp.id('961.assignment'), 2)
  returning id into v;
  insert into t values ('961.run2', v);
  v := pg_temp.create_user('supervisor@mfr-961.example.test');
  perform pg_temp.add_member(v, pg_temp.id('961.org'), '{supervisor}');
  insert into t values ('961.supervisor', v);
end $$;

-- Commit and produce both runs; the operator acknowledges the guidelines.
select pg_temp.act_as(pg_temp.id('961.owner'));
select pg_temp.accept(pg_temp.id('961.agreement'));
select public.commit_run(pg_temp.id('961.run'));
select public.commit_run(pg_temp.id('961.run2'));
reset role;
select pg_temp.act_as(pg_temp.id('961.operator'));
select public.acknowledge_guidelines(pg_temp.id('961.protocol'));
select public.log_production(pg_temp.id('961.run'), gen_random_uuid(), now(), '{"temp": {"value": 25}, "thickness": {"value": 100}}');
select public.log_production(pg_temp.id('961.run2'), gen_random_uuid(), now(), '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
insert into t select 's1', id from public.samples where run_id = pg_temp.id('961.run');
insert into t select 's2', id from public.samples where run_id = pg_temp.id('961.run2');
insert into t select 'day7', id from public.observations where sample_id = pg_temp.id('s1') and day_offset = 7;

create function pg_temp.code(p text) returns text language sql stable as $$ select code from public.samples where id = pg_temp.id(p) $$;
grant execute on function pg_temp.code(text) to authenticated;

select plan(39);

-- ===================== Labels =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select is(public.record_label_print(pg_temp.id('961.run')), false, 'the operator prints the labels the first time');
select throws_like($$ select public.record_label_print(pg_temp.id('961.run')) $$,
  '%ask a supervisor to reprint%', 'an operator can''t reprint labels');
reset role;
select pg_temp.act_as(pg_temp.id('961.supervisor'));
select is(public.record_label_print(pg_temp.id('961.run'), 'label smudged'), true, 'a supervisor reprints them');
reset role;
select is((select note from public.custody_events where sample_id = pg_temp.id('s1') and kind = 'label_reprinted'),
  'label smudged', 'the reprint is logged on the sample with its reason');

-- ===================== QA-008: wrong sample caught before anything is recorded =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select lives_ok($$ select public.scan_sample(pg_temp.code('s1'), 'camera') $$, 'the operator scans run 1''s sample (labelled)');
select throws_like($$ select public.scan_sample(pg_temp.code('s2'), 'camera', pg_temp.id('s1')) $$,
  '%wrong sample: you scanned FB-961-R002-S01 (run R002), but this task is for FB-961-R001-S01. Nothing was recorded.%',
  'QA-008: scanning another run''s sample for this task is refused, naming both');
reset role;
select is((select count(*)::int from public.custody_events where sample_id = pg_temp.id('s2') and kind in ('labelled', 'scanned')), 0,
  'QA-008: nothing was recorded for the wrong sample');
select pg_temp.act_as(pg_temp.id('961.operator'));
select lives_ok($$ select public.scan_sample(pg_temp.code('s2'), 'camera') $$, 'run 2''s sample is labelled on its own');
reset role;
-- Another operator of the same company hasn't scanned run 1's sample.
do $$ declare v uuid; begin
  v := pg_temp.create_user('operator2@mfr-961.example.test');
  perform pg_temp.add_member(v, pg_temp.id('961.org'), '{operator}');
  insert into t values ('961.operator2', v);
end $$;
select pg_temp.act_as(pg_temp.id('961.operator2'));
select public.acknowledge_guidelines(pg_temp.id('961.protocol'));
select throws_like($$ select public.record_unscheduled_observation(pg_temp.id('s1'), gen_random_uuid(), 'camera',
                        '{"rating": {"value": 3}}') $$,
  '%scan this sample''s label before recording it%', 'QA-008: recording a sample this person didn''t scan is refused, even through the API');
select throws_like($$ select public.scan_sample(pg_temp.code('s1'), 'camera', pg_temp.id('s2')) $$,
  '%wrong sample%', 'QA-008: the check works in both directions');
select lives_ok($$ select public.scan_sample(pg_temp.code('s1'), 'typed', pg_temp.id('s1')) $$, 'scanning the expected sample works');
select isnt(public.record_unscheduled_observation(pg_temp.id('s1'), gen_random_uuid(), 'typed', '{"rating": {"value": 3}}'),
  null, 'after scanning the right sample, the observation is recorded');
reset role;
select is((select count(*)::int from public.flags where sample_id = pg_temp.id('s1') and kind = 'typed_sample_id'), 1,
  'a typed ID is flagged for review');

-- ===================== Custody =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.record_custody(pg_temp.id('s1'), 'moved', 'to chamber', '') $$,
  '%say where the sample is now%', 'a move needs the new location');
select isnt(public.record_custody(pg_temp.id('s1'), 'moved', 'into the humidity chamber', 'Chamber B, shelf 2'), null,
  'the operator records a move');
reset role;
select is((select storage_location from public.samples where id = pg_temp.id('s1')), 'Chamber B, shelf 2',
  'the move updates where the sample is kept');
select pg_temp.act_as(pg_temp.id('962.operator'));
select throws_like($$ select public.record_custody(pg_temp.id('s1'), 'moved', '', 'elsewhere') $$,
  '%sample not found%', 'QA-001: another company can''t touch this sample');
reset role;

-- ===================== QA-009: split a sample =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.sub_sample(pg_temp.id('s1'), 2, ' ') $$, '%say why%', 'a split needs a reason');
select lives_ok($$ insert into t select 'children', unnest(public.sub_sample(pg_temp.id('s1'), 2, 'retained portion for re-testing')) limit 1 $$,
  'the operator splits the sample in two');
reset role;
select results_eq($$ select code, parent_sample_id = pg_temp.id('s1'), status::text from public.samples
                      where parent_sample_id = pg_temp.id('s1') order by code $$,
  $$ values ('FB-961-R001-S02', true, 'awaiting_label'), ('FB-961-R001-S03', true, 'awaiting_label') $$,
  'QA-009: each child has its own ID, links to its parent and needs its own label');
select is((select count(*)::int from public.observations o join public.samples s on s.id = o.sample_id
            where s.parent_sample_id = pg_temp.id('s1') and o.day_offset = 7), 2,
  'QA-009: each child takes the parent''s remaining day-7 observation');
select is((select count(*)::int from public.observations o join public.samples s on s.id = o.sample_id
            where s.parent_sample_id = pg_temp.id('s1') and o.day_offset = 0), 0,
  'past windows stay with the parent');
select ok((select note like 'Split into FB-961-R001-S02, FB-961-R001-S03%' from public.custody_events
            where sample_id = pg_temp.id('s1') and kind = 'sub_sampled'), 'the parent''s history records the split');
select ok((select note like 'Split from FB-961-R001-S01%' from public.custody_events
            where sample_id = (select id from public.samples where code = 'FB-961-R001-S02') and kind = 'created'),
  'each child''s history starts with where it came from');

-- ===================== QA-048: a destroyed sample =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.end_sample(pg_temp.id('s1'), 'destroyed', '') $$, '%give the reason%', 'ending a sample needs a reason');
select throws_like($$ select public.end_sample(pg_temp.id('s1'), 'active', 'x') $$, '%consumed, destroyed, lost or transferred%',
  'only an ending status is accepted');
select is(public.end_sample(pg_temp.id('s1'), 'destroyed', 'panel cracked during the thickness measurement'), 2,
  'QA-048: destroying the sample closes its open observations (day 0 and day 7)');
reset role;
select results_eq($$ select status::text, status_reason from public.observations where id = pg_temp.id('day7') $$,
  $$ values ('not_applicable', 'Sample FB-961-R001-S01 destroyed: panel cracked during the thickness measurement') $$,
  'QA-048: the later observation is Not applicable, with the reason');
select is((select count(*)::int from public.observations where sample_id = pg_temp.id('s1') and kind = 'unscheduled' and status = 'submitted'), 1,
  'what was recorded before stays');
select is((select count(*)::int from public.observations o join public.samples s on s.id = o.sample_id
            where s.parent_sample_id = pg_temp.id('s1') and o.status = 'scheduled'), 2,
  'QA-009: the children keep their own schedule when the parent is destroyed');
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.scan_sample(pg_temp.code('s1'), 'camera') $$, '%destroyed and takes no more observations%',
  'QA-048: a destroyed sample can''t be scanned for new work');
select throws_like($$ select public.submit_observation(pg_temp.id('day7'), gen_random_uuid(), 'camera', '{}') $$,
  '%not applicable%', 'QA-048: its Not-applicable observation can''t be submitted');
reset role;

-- ===================== Incidents =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select is(public.report_incident(pg_temp.id('961.run2'), '00000000-0000-4000-8000-000000000961', 'Solvent vapour alarm', 'Stopped the line, ventilated', true),
          public.report_incident(pg_temp.id('961.run2'), '00000000-0000-4000-8000-000000000961', 'Solvent vapour alarm', 'Stopped the line, ventilated', true),
  'an incident report is idempotent by request id');
reset role;
select results_eq($$ select proposed_outcome::text from public.runs where id = pg_temp.id('961.run2') $$,
  $$ values ('aborted_for_safety') $$, 'a safety stop proposes Aborted for safety');
select pg_temp.act_as(pg_temp.id('962.owner'));
select is_empty($$ select id from public.incidents $$, 'QA-001: another company can''t read the incident');
reset role;

-- ===================== Reassignment and device backlog =====================
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.reassign_run(pg_temp.id('961.run2'), pg_temp.id('961.operator2')) $$,
  '%company owner or a supervisor%', 'an operator can''t reassign work');
select public.report_unsent_work('device-tablet-0001', 'Line 2 tablet', 3, now() - interval '2 hours');
reset role;
select pg_temp.act_as(pg_temp.id('961.supervisor'));
select throws_like($$ select public.reassign_run(pg_temp.id('961.run2'), pg_temp.id('962.operator')) $$,
  '%active member of your company%', 'work can''t be assigned to another company''s operator');
select public.reassign_run(pg_temp.id('961.run2'), pg_temp.id('961.operator2'));
select is((select unsent_count from public.device_backlogs where user_id = pg_temp.id('961.operator')), 3,
  'the supervisor sees how much unsent work the operator''s device holds');
reset role;
select is((select assigned_to from public.runs where id = pg_temp.id('961.run2')), pg_temp.id('961.operator2'),
  'the supervisor reassigned the run');

select * from finish();
rollback;
