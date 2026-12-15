-- M12 Dataset Studio (database).
-- QA-020 (Incomplete runs under the partial-data policy), QA-035 (a record in a delivered release is
-- invalidated: releases and buyers identified, correction case), QA-037 (a use the agreements don't
-- permit is blocked), QA-039 (held-out data kept out of training unless an exception is recorded),
-- QA-057 / QA-058 (grouped-split rule), QA-060 (an evaluation set released for training is marked
-- compromised for that buyer), sign-offs and failed checks block a commercial release (QA-019,
-- QA-049 at database level), rebuild results (QA-036), access.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
-- Real-program verification and sign-off are recorded against the expert's profile.
insert into public.expert_profiles (user_id, qualifications, synthetic)
  values (pg_temp.id('df_expert'), 'Synthetic test expert', true);
select pg_temp.slice_fixture('real', '951', 'MFR-951');
select pg_temp.slice_fixture('real', '952', 'MFR-952');
select pg_temp.slice_fixture('real', '953', 'MFR-953');
select pg_temp.slice_fixture('synthetic', '954', 'MFR-954');
insert into t values ('df_admin', pg_temp.create_user('df-admin@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');
-- 951 allows evaluation only; 952 and 953 allow training and evaluation.
update public.agreements set permitted_uses = '{evaluation}' where id = pg_temp.id('951.agreement');
update public.agreements set permitted_uses = '{ai_training,evaluation}' where id in (pg_temp.id('952.agreement'), pg_temp.id('953.agreement'));

create function pg_temp.produce(p text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour',
    '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  perform public.scan_sample('FB-' || p || '-R001-S01', 'camera');
  reset role;
end $$;
select pg_temp.produce(p) from unnest(array['951', '952', '953', '954']) p;
-- A second sample in 952's run: the operator splits the panel (M6).
insert into t select 's1', id from public.samples where code = 'FB-952-R001-S01';
select pg_temp.act_as(pg_temp.id('952.operator'));
select public.sub_sample(pg_temp.id('s1'), 1, 'Panel cut in two for parallel ageing');
reset role;
insert into t select 's2', id from public.samples where parent_sample_id = pg_temp.id('s1');
select private.finalise_verification(pg_temp.id(p || '.run'), 'failed') from unnest(array['951', '952', '954']) p;
-- 953 is Incomplete: its day 7 check-in was missed.
update public.observations set status = 'verified', submitted_at = now(), received_at = now()
 where run_id = pg_temp.id('953.run') and day_offset = 0;
update public.observations set status = 'missed', status_reason = 'test' where run_id = pg_temp.id('953.run') and day_offset = 7;
select private.finalise_verification(pg_temp.id('953.run'), 'inconclusive');

create function pg_temp.release(p text, p_body jsonb) returns uuid language sql as $$
  select public.create_dataset_release(pg_temp.id(p || '.program'), 'fieldbook-release/2', p_body);
$$;
-- The worker's build: manifest, checks and the pinned input.
create function pg_temp.built(r uuid, checks jsonb default '[{"check": "identifiers", "passed": true, "detail": "none found"}]')
returns void language sql as $$
  select public.record_release_build_v2(r, '{"files": []}', repeat('a', 64), r::text, checks, 'sources/' || r || '.json', repeat('b', 64));
$$;
grant execute on function pg_temp.release(text, jsonb) to authenticated;

select plan(34);

-- ===================== Grouped splits (QA-057, QA-058) =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.set_split_policy(pg_temp.id('952.program'), 'sample', 'x') $$, '%the expert sets%',
  'only the expert sets the grouping level');
select pg_temp.act_as(pg_temp.id('df_expert'));
select lives_ok($$ select public.set_split_policy(pg_temp.id('952.program'), 'run', 'Day-to-day records of one batch are correlated') $$,
  'the expert sets the grouping level (batch)');
select throws_like($$ select public.assign_split(pg_temp.id('952.program'), jsonb_build_array(
                        jsonb_build_object('sample_id', pg_temp.id('s1'), 'side', 'training'),
                        jsonb_build_object('sample_id', pg_temp.id('s2'), 'side', 'held_out'))) $$,
  '%both sides%', 'QA-057: two samples of one batch can''t be on both sides');
select lives_ok($$ select public.set_split_policy(pg_temp.id('952.program'), 'manufacturer', 'Generalise to new factories') $$,
  'grouping by manufacturer');
select throws_like($$ select public.assign_split(pg_temp.id('952.program'), jsonb_build_array(
                        jsonb_build_object('sample_id', pg_temp.id('s1'), 'side', 'training'),
                        jsonb_build_object('sample_id', pg_temp.id('s2'), 'side', 'held_out'))) $$,
  '%both sides%', 'QA-058: one manufacturer''s records can''t be on both sides');
select lives_ok($$ select public.set_split_policy(pg_temp.id('952.program'), 'sample', 'Each panel ages independently') $$,
  'grouping by sample');
select is(public.assign_split(pg_temp.id('952.program'), jsonb_build_array(
            jsonb_build_object('sample_id', pg_temp.id('s1'), 'side', 'training'),
            jsonb_build_object('sample_id', pg_temp.id('s2'), 'side', 'held_out'))), 2,
  'at sample level the two panels can go to different sides');
select throws_like($$ select public.set_split_policy(pg_temp.id('952.program'), 'run', 'x') $$, '%both sides%',
  'a grouping change that would split a group is refused');
select isnt(public.lock_split(pg_temp.id('952.program')), null, 'the expert locks the split');
select throws_like($$ select public.assign_split(pg_temp.id('952.program'), jsonb_build_array(
                        jsonb_build_object('sample_id', pg_temp.id('s2'), 'side', 'training'))) $$,
  '%locked%', 'a locked split can''t change');
reset role;

-- ===================== Uses and agreements (QA-037) =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select pg_temp.release('951', '{"version": "1.0", "uses": ["ai_training"], "buyer": "Lab A", "license": "L1"}') $$,
  '%lock the training%', 'a training release needs a locked split');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select public.set_split_policy(pg_temp.id('951.program'), 'sample', 'per panel');
select public.assign_split(pg_temp.id('951.program'), jsonb_build_array(jsonb_build_object('sample_id',
  (select id from public.samples where code = 'FB-951-R001-S01'), 'side', 'training')));
select public.lock_split(pg_temp.id('951.program'));
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select pg_temp.release('951', '{"version": "1.0", "uses": ["ai_training"], "buyer": "Lab A", "license": "L1"}') $$,
  '%don''t permit this use: MFR-951 (ai_training)%', 'QA-037: a use the agreement doesn''t permit is blocked');
select lives_ok($$ select pg_temp.release('951', '{"version": "1.0", "uses": ["evaluation"], "buyer": "Lab A", "license": "L1"}') $$,
  'a permitted use is allowed');
select throws_like($$ select pg_temp.release('954', '{"version": "1.0", "uses": ["evaluation"]}') $$,
  '%never released for sale, training or evaluation%', 'synthetic data never goes into a training or evaluation release');

-- ===================== Held-out data (QA-039, QA-060) =====================
insert into t select 'train1', pg_temp.release('952', '{"version": "1.0", "uses": ["ai_training"], "buyer": "Lab A", "license": "L-TRAIN"}');
reset role;
select results_eq($$ select included, reason from public.release_samples where release_id = pg_temp.id('train1') order by included desc $$,
  $$ values (true, 'included'), (false, 'held-out evaluation sample: excluded from training') $$,
  'QA-039: a training release leaves the held-out sample out');
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select pg_temp.release('952', '{"version": "1.1", "uses": ["ai_training"], "buyer": "Lab A", "license": "L", "held_out_exception": "Buyer contract"}') $$,
  '%recorded by an admin%', 'only an admin records a held-out exception');
select pg_temp.act_as(pg_temp.id('df_admin'));
insert into t select 'train2', pg_temp.release('952', '{"version": "1.1", "uses": ["ai_training"], "buyer": "Lab A", "license": "L-TRAIN", "held_out_exception": "Buyer contract clause 4 requires the full set"}');
reset role;
select is((select count(*)::int from public.release_samples where release_id = pg_temp.id('train2') and included), 2,
  'QA-039: with a recorded exception the held-out sample goes in');

-- Built, checked, signed and released.
set local role service_role;
select pg_temp.built(pg_temp.id('train2'));
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.publish_release(pg_temp.id('train2')) $$, '%scientific sign-off and the data rights review%',
  'a commercial release needs both sign-offs');
select throws_like($$ select public.sign_release(pg_temp.id('train2'), 'scientific', 'ok') $$, '%qualified expert%',
  'a designer can''t give the scientific sign-off');
select pg_temp.act_as(pg_temp.id('df_expert'));
select lives_ok($$ select public.sign_release(pg_temp.id('train2'), 'scientific', 'Valid within 25 °C conditions; one run') $$,
  'the expert signs, noting limitations');
select pg_temp.act_as(pg_temp.id('df_admin'));
select lives_ok($$ select public.sign_release(pg_temp.id('train2'), 'data_rights', 'No formulations or supplier details; codes only') $$,
  'the data rights review is recorded');
select lives_ok($$ select public.publish_release(pg_temp.id('train2')) $$, 'the release is published');
reset role;
select results_eq($$ select buyer, license from public.release_deliveries where release_id = pg_temp.id('train2') $$,
  $$ values ('Lab A', 'L-TRAIN') $$, 'the buyer and license are recorded');
select is((select release_id from public.compromised_evaluations where program_id = pg_temp.id('952.program') and buyer = 'Lab A'),
  pg_temp.id('train2'), 'QA-060: the evaluation set is marked compromised for that buyer');
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t select 'eval_a', pg_temp.release('952', '{"version": "2.0", "uses": ["evaluation"], "buyer": "Lab A", "license": "L-EVAL"}');
insert into t select 'eval_b', pg_temp.release('952', '{"version": "2.1", "uses": ["evaluation"], "buyer": "Lab B", "license": "L-EVAL"}');
reset role;
select results_eq($$ select version, compromised_label from public.dataset_releases where id in (pg_temp.id('eval_a'), pg_temp.id('eval_b')) order by version $$,
  $$ values ('2.0', true), ('2.1', false) $$, 'QA-060: a later evaluation release to that buyer is labelled compromised; another buyer''s isn''t');
select results_eq($$ select included from public.release_samples where release_id = pg_temp.id('eval_b') order by included $$,
  $$ values (false), (true) $$, 'an evaluation release takes the held-out sample only');

-- ===================== Failed checks block (QA-019, QA-049) =====================
set local role service_role;
select pg_temp.built(pg_temp.id('eval_b'), '[{"check": "identifiers", "passed": false, "detail": "instrument file contains Synthetic MFR-952"}]');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.publish_release(pg_temp.id('eval_b')) $$, '%automatic checks failed: instrument file contains%',
  'QA-019/QA-049: a release with identifiers left in it is blocked');

-- ===================== Partial data (QA-020) =====================
insert into t select 'p1', pg_temp.release('953', '{"version": "1.0", "include_partial": true}');
insert into t select 'p0', pg_temp.release('953', '{"version": "1.1"}');
reset role;
select results_eq($$ select included, reason from public.release_items where release_id in (pg_temp.id('p1'), pg_temp.id('p0')) order by included desc $$,
  $$ values (true, 'incomplete, included as partial'), (false, 'incomplete, excluded by the partial-data policy') $$,
  'QA-020: an Incomplete run goes in only under the partial-data policy, labelled partial');

-- ===================== Correction and recall (QA-035) =====================
select pg_temp.act_as(pg_temp.id('952.operator'));
select public.correct_measurement((select m.id from public.measurements m join public.variables v on v.id = m.variable_id
  where m.run_id = pg_temp.id('952.run') and v.key = 'thickness' and m.superseded_by is null), '{"value": 140, "note": "Recalibrated gauge"}', 'Gauge was off');
reset role;
select results_eq($$ select release_id, reason from public.correction_cases where run_id = pg_temp.id('952.run') $$,
  $$ values (pg_temp.id('train2'), 'run changed from verified to pending_review') $$,
  'QA-035: the released dataset containing the run is identified and a correction case opened');
select pg_temp.act_as(pg_temp.id('df_designer'));
select is(public.decide_correction_case((select id from public.correction_cases where run_id = pg_temp.id('952.run')), 'recall',
  'Thickness was mis-measured; the buyer must stop using version 1.1'), 1, 'QA-035: deciding notifies every buyer who received it');
reset role;
select results_eq($$ select d.status::text, n.acknowledged_at is null from public.dataset_releases d
                      join public.correction_cases c on c.release_id = d.id join public.correction_notices n on n.case_id = c.id
                     where d.id = pg_temp.id('train2') $$,
  $$ values ('recalled', true) $$, 'the release is recalled; the buyer''s acknowledgement is awaited');

-- ===================== Rebuild and access =====================
set local role service_role;
select ok(public.record_release_rebuild(pg_temp.id('train2'), repeat('a', 64)), 'QA-036: a matching rebuild is recorded');
reset role;
select pg_temp.act_as(pg_temp.id('952.owner'));
select is((select count(*)::int from public.split_assignments) + (select count(*)::int from public.release_deliveries)
          + (select count(*)::int from public.correction_cases), 0, 'manufacturers see none of this');
select throws_like($$ select public.release_identifiers(pg_temp.id('train2')) $$, '%permission denied%',
  'only the worker reads the identifier list');

select * from finish();
rollback;
