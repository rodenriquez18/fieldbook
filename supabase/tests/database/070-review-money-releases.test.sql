-- M3.4-M3.5 Review, expert verification, earnings and releases.
-- QA-015 (one decision per revision), QA-005 (failed but verified: earns and is exported),
-- QA-053 (synthetic: simulation ledger only; payment API refuses), QA-059 (financial report excludes
-- synthetic), releases: synthetic stays synthetic, released datasets are locked.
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
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('real', '903', 'MFR-903', 'per_verified_run');

-- Bring both runs to "pending review" through the real functions.
create function pg_temp.produce(p text) returns void
language plpgsql as $$
declare
  v_photo uuid;
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  reset role;
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now(),
    '{"temp": {"value": 26}, "thickness": {"value": 104}}');
  perform public.scan_sample('FB-' || p || '-R001-S01', 'camera');
  select evidence_id into v_photo from public.register_evidence(gen_random_uuid(), pg_temp.id(p || '.run'),
    (select id from public.samples where code = 'FB-' || p || '-R001-S01'),
    (select id from public.observations where run_id = pg_temp.id(p || '.run') and day_offset = 0),
    'photo', 'image/jpeg', 2000000, md5(p) || md5(p), 2000, 1500, 'in_app',
    '{"brightness": 120, "dark_share": 0, "bright_share": 0, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
  reset role;
  perform pg_temp.fake_upload(v_photo);
  insert into t values (p || '.photo', v_photo);
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.confirm_evidence(v_photo);
  perform public.submit_observation((select id from public.observations where run_id = pg_temp.id(p || '.run') and day_offset = 0),
    gen_random_uuid(), 'camera', '{"blistering": {"value": true}, "rating": {"value": 2}}');
  perform public.propose_outcome(pg_temp.id(p || '.run'), 'failed');
  reset role;
end $$;
select pg_temp.produce('901');
select pg_temp.produce('903');

select plan(33);

select is((select quality_status::text from public.runs where id = pg_temp.id('901.run')), 'pending_review', 'the run waits for data review');
select is((select proposed_outcome::text from public.runs where id = pg_temp.id('901.run')), 'failed', 'the operator proposed Failed');

-- ===================== Data review (QA-015) =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.review_run(pg_temp.id('901.run'), 1, 'verified', 'failed') $$,
  '%only data reviewers%', 'a manufacturer can''t review its own run');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.review_run(pg_temp.id('901.run'), 1, 'verified', 'failed') $$,
  '%record changed%', 'QA-015: a decision on an out-of-date revision is refused');
select throws_like($$ select public.review_run(pg_temp.id('901.run'), (select revision from public.runs where id = pg_temp.id('901.run')),
                        'needs_correction', null, '') $$,
  '%reviews_instructions%', 'asking for a correction needs instructions');
select lives_ok($$ select public.review_run(pg_temp.id('901.run'), (select revision from public.runs where id = pg_temp.id('901.run')),
                     'verified', 'failed', '') $$, 'the data reviewer verifies the run');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer2'));
select throws_like($$ select public.review_run(pg_temp.id('901.run'), (select revision from public.runs where id = pg_temp.id('901.run')),
                        'verified', 'failed', '') $$,
  '%already reviewed%', 'QA-015: a second reviewer acting on the same revision is refused');
reset role;
select is((select count(*)::int from public.reviews where run_id = pg_temp.id('901.run')), 1, 'QA-015: exactly one decision was recorded');
select results_eq($$ select quality_status::text, expert_status::text from public.runs where id = pg_temp.id('901.run') $$,
  $$ values ('pending_review', 'pending') $$, 'after data review the run waits for expert verification');
select is((select count(*)::int from public.simulation_ledger_entries), 0, 'nothing is earned before the expert signs off');

-- ===================== Expert verification and annotations =====================
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.expert_verify_run(pg_temp.id('901.run'), (select revision from public.runs where id = pg_temp.id('901.run')), 'verified', 'failed') $$,
  '%only expert reviewers%', 'a data reviewer can''t give expert verification');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select public.add_expert_annotation(pg_temp.id('901.run'), 'observed_fact', 'Blistering at day 0', 'high', '{}') $$,
  '%expert_annotations_check%', 'an observed fact must link its evidence');
select throws_like($$ select public.add_expert_annotation(pg_temp.id('901.run'), 'observed_fact', 'Blistering', 'high', array[pg_temp.id('903.photo')]) $$,
  '%must belong to this run%', 'linked evidence must come from the same run');
select lives_ok($$ select public.add_expert_annotation(pg_temp.id('901.run'), 'observed_fact', 'Blistering at day 0', 'high', array[pg_temp.id('901.photo')]) $$,
  'an observed fact is recorded with its photo');
select lives_ok($$ select public.add_expert_annotation(pg_temp.id('901.run'), 'hypothesis', 'Moisture ingress at 90 % RH', 'medium', '{}',
                     'Surface contamination', 'One run only') $$, 'a hypothesis is recorded as a hypothesis');
select lives_ok($$ select public.expert_verify_run(pg_temp.id('901.run'), (select revision from public.runs where id = pg_temp.id('901.run')), 'verified', 'failed') $$,
  'the expert verifies and confirms the outcome Failed');
reset role;
select results_eq($$ select quality_status::text, outcome::text, expert_status::text from public.runs where id = pg_temp.id('901.run') $$,
  $$ values ('verified', 'failed', 'verified') $$, 'QA-005: a failed run is verified; outcome and data quality are separate');

-- ===================== Money: simulation only (QA-053, QA-005) =====================
select results_eq($$ select kind::text, amount_minor from public.simulation_ledger_entries where program_id = pg_temp.id('901.program') order by kind $$,
  $$ values ('earned', 100000::bigint), ('payable', 100000::bigint) $$,
  'QA-005/QA-053: the failed but verified run earns its full rate, in the simulation ledger, and becomes payable there');
select is((select count(*)::int from public.ledger_entries where program_id = pg_temp.id('901.program'))
          + (select count(*)::int from public.payments where program_id = pg_temp.id('901.program')), 0,
  'QA-053: no real ledger entry or payment exists for the synthetic program');
select throws_like($$ insert into public.ledger_entries (program_id, assignment_id, organization_id, kind, amount_minor, currency, idempotency_key)
                      values (pg_temp.id('901.program'), pg_temp.id('901.assignment'), pg_temp.id('901.org'), 'earned', 1, 'USD', 'x') $$,
  '%never touch real money%', 'QA-053: the database refuses a real ledger row for a synthetic program');
select throws_like($$ insert into public.payments (program_id, assignment_id, amount_minor, currency, idempotency_key)
                      values (pg_temp.id('901.program'), pg_temp.id('901.assignment'), 1, 'USD', 'y') $$,
  '%never touch real money%', 'QA-053: the database refuses a payment for a synthetic program');
select pg_temp.act_as(pg_temp.id('df_approver'));
select throws_like($$ select public.approve_payment(pg_temp.id('901.assignment'), 'k1') $$,
  '%don''t exist for synthetic%', 'QA-053: the payment API refuses synthetic programs');
reset role;
select throws_like($$ insert into public.simulation_ledger_entries (program_id, assignment_id, organization_id, kind, amount_minor, currency, idempotency_key)
                      values (pg_temp.id('901.program'), pg_temp.id('901.assignment'), pg_temp.id('901.org'), 'earned', 60000, 'USD', 'z') $$,
  '%exceed the contract value%', 'earnings can''t exceed the contract value');
select throws_like($$ delete from public.simulation_ledger_entries $$, '%append-only%', 'the simulation ledger is append-only');

-- A real program, verified the same way, earns in the real ledger.
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('903.run'), (select revision from public.runs where id = pg_temp.id('903.run')), 'verified', 'failed', '');
reset role;
select pg_temp.act_as(pg_temp.id('df_expert'));
select public.expert_verify_run(pg_temp.id('903.run'), (select revision from public.runs where id = pg_temp.id('903.run')), 'verified', 'failed');
reset role;
select results_eq($$ select kind::text from public.ledger_entries where program_id = pg_temp.id('903.program') order by kind $$,
  $$ values ('earned'), ('payable') $$, 'a real verified run earns in the real ledger (per-run terms: payable at once)');
select is((select count(*)::int from public.simulation_ledger_entries where program_id = pg_temp.id('903.program')), 0,
  'real money never goes into the simulation ledger');
select is((select count(*)::int from public.earnings_by_organization where organization_id = pg_temp.id('901.org')), 0,
  'QA-059: the financial report has no synthetic rows, by construction');

-- ===================== Releases =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t select 'release', public.create_release(pg_temp.id('901.program'), '1.0', false, 'fieldbook-release/1');
reset role;
select results_eq($$ select release_kind::text, status::text from public.dataset_releases where id = pg_temp.id('release') $$,
  $$ values ('synthetic_demo', 'building') $$, 'a synthetic program''s release is labelled synthetic and queued to build');
select results_eq($$ select included, reason, outcome::text from public.release_items where release_id = pg_temp.id('release') $$,
  $$ values (true, 'verified', 'failed') $$, 'QA-005: the failed but verified run is included');
select throws_like($$ insert into public.dataset_releases (program_id, version, release_kind, generator_version, rules_version)
                      values (pg_temp.id('901.program'), '9.0', 'commercial', 'g', 'r') $$,
  '%never enter a commercial release%', 'synthetic data can never enter a commercial release');
set local role service_role;
select public.record_release_build(pg_temp.id('release'), '{"files": []}', repeat('c', 64), pg_temp.id('release')::text);
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select isnt(public.publish_release(pg_temp.id('release')), null, 'a built release is released');
reset role;
select throws_like($$ update public.dataset_releases set manifest = '{}' where id = pg_temp.id('release') $$,
  '%locked%', 'a released dataset can''t be changed');
select pg_temp.act_as(pg_temp.id('901.owner'));
select is((select count(*)::int from public.dataset_releases), 0, 'manufacturers never see releases');
reset role;

select * from finish();
rollback;
