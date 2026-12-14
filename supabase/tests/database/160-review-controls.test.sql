-- M10 Review and verification (database).
-- QA-024 (an approved measurement is corrected: old, new, actor and reason are traceable), disputes
-- (EC-33), QA-029 (a random evidence request that expires unanswered flags the run for audit),
-- audits block verification, and Slack notifications: codes only (QA-063), the demo channel for
-- synthetic programs (QA-068), idempotent delivery records (QA-064), worker-only access (QA-065).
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
select pg_temp.slice_fixture('real', '964', 'MFR-964');

create function pg_temp.produce(p text) returns void
language plpgsql as $$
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
create function pg_temp.rev(p text) returns integer language sql stable as $$
  select revision from public.runs where id = pg_temp.id(p || '.run');
$$;
create function pg_temp.thickness(p text) returns uuid language sql stable as $$
  select m.id from public.measurements m join public.variables v on v.id = m.variable_id
   where m.run_id = pg_temp.id(p || '.run') and v.key = 'thickness' and m.superseded_by is null;
$$;
create function pg_temp.sample(p text) returns uuid language sql stable as $$
  select id from public.samples where run_id = pg_temp.id(p || '.run') limit 1;
$$;
grant execute on function pg_temp.rev(text), pg_temp.thickness(text), pg_temp.sample(text) to authenticated, service_role;
select pg_temp.produce('961');
select pg_temp.produce('962');
select pg_temp.produce('964');
insert into t values ('961.m1', pg_temp.thickness('961'));
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('961.run'), pg_temp.rev('961'), 'verified', 'successful');
select pg_temp.act_as(pg_temp.id('df_expert'));
select public.expert_verify_run(pg_temp.id('961.run'), pg_temp.rev('961'), 'verified', 'successful', '');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select public.review_run(pg_temp.id('962.run'), pg_temp.rev('962'), 'invalid', null, 'Photos do not show the sample label');
reset role;

select plan(51);

-- ===================== QA-024: corrections keep their history =====================
select is((select quality_status::text from public.runs where id = pg_temp.id('961.run')), 'verified', 'the run was verified');
select pg_temp.act_as(pg_temp.id('962.operator'));
select throws_like($$ select public.correct_measurement(pg_temp.id('961.m1'), '{"value": 105}', 'Typo') $$,
  '%measurement not found%', 'another company can''t correct it');
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.correct_measurement(pg_temp.id('961.m1'), '{"value": 105}', ' ') $$,
  '%reason%', 'a correction needs a reason');
insert into t select '961.m2', public.correct_measurement(pg_temp.id('961.m1'), '{"value": 105}', 'Gauge read 105, typed 100');
reset role;
select results_eq($$ select value_number, superseded_by from public.measurements where id = pg_temp.id('961.m1') $$,
  $$ values (100::numeric, pg_temp.id('961.m2')) $$, 'QA-024: the old value is kept, marked as replaced');
select is((select value_number from public.measurements where id = pg_temp.id('961.m2')), 105::numeric, 'the new value is recorded');
select results_eq($$ select old_value, new_value, actor, reason, run_revision from public.revisions
                     where old_measurement_id = pg_temp.id('961.m1') $$,
  $$ values ('{"value": 100, "unit": "µm"}'::jsonb, '{"value": 105, "unit": "µm"}'::jsonb, pg_temp.id('961.operator'),
             'Gauge read 105, typed 100', pg_temp.rev('961')) $$,
  'QA-024: the revision holds old, new, actor and reason');
select ok((select created_at is not null from public.revisions where old_measurement_id = pg_temp.id('961.m1')), 'and when');
select results_eq($$ select quality_status::text, expert_status::text from public.runs where id = pg_temp.id('961.run') $$,
  $$ values ('pending_review', 'not_required') $$, 'correcting a verified record sends it back to Pending review');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('961.run') and kind = 'corrected_after_verification'), 1,
  'the correction after verification is flagged');
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.correct_measurement(pg_temp.id('961.m1'), '{"value": 106}', 'Again') $$,
  '%already corrected%', 'a replaced value can''t be corrected again; correct the latest');
reset role;
select throws_like($$ update public.measurements set value_number = 1 where id = pg_temp.id('961.m2') $$,
  '%append-only%', 'a value is never overwritten, even by the database owner');
select throws_like($$ update public.measurements set superseded_by = pg_temp.id('961.m2') where id = pg_temp.id('961.m1') $$,
  '%append-only%', 'and a replacement can''t be redirected');
select throws_like($$ delete from public.revisions $$, '%append-only%', 'revisions are append-only');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.review_run(pg_temp.id('961.run'), pg_temp.rev('961') - 1, 'verified', 'successful') $$,
  '%record changed%', 'a review of the old revision is refused (QA-015)');
select lives_ok($$ select public.review_run(pg_temp.id('961.run'), pg_temp.rev('961'), 'verified', 'successful') $$,
  'the corrected revision is reviewed');
select pg_temp.act_as(pg_temp.id('962.owner'));
select is((select count(*)::int from public.revisions), 0, 'another company sees no revisions');
select pg_temp.act_as(pg_temp.id('961.owner'));
select is((select count(*)::int from public.revisions), 1, 'the company sees its own');

-- ===================== Disputes (EC-33) =====================
select pg_temp.act_as(pg_temp.id('962.operator'));
select throws_like($$ select public.open_dispute(pg_temp.id('962.run'), 'The label is visible') $$,
  '%only the company owner%', 'an operator can''t dispute');
select pg_temp.act_as(pg_temp.id('961.owner'));
select throws_like($$ select public.open_dispute(pg_temp.id('961.run'), 'x') $$,
  '%only a rejected%', 'only a rejected run can be disputed');
select pg_temp.act_as(pg_temp.id('962.owner'));
insert into t select 'dispute', public.open_dispute(pg_temp.id('962.run'), 'The label is visible in the second photo');
select throws_like($$ select public.open_dispute(pg_temp.id('962.run'), 'again') $$,
  '%disputes_one_open%', 'one open dispute per run');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.decide_dispute(pg_temp.id('dispute'), true, 'ok') $$,
  '%second reviewer%', 'the reviewer who rejected the run can''t decide the dispute');
select pg_temp.act_as(pg_temp.id('df_reviewer2'));
select throws_like($$ select public.decide_dispute(pg_temp.id('dispute'), true, ' ') $$, '%explain%', 'a decision needs a note');
select lives_ok($$ select public.decide_dispute(pg_temp.id('dispute'), true, 'Label readable in photo 2') $$,
  'a second reviewer upholds the dispute');
reset role;
select results_eq($$ select d.status::text, r.quality_status::text from public.disputes d join public.runs r on r.id = d.run_id
                     where d.id = pg_temp.id('dispute') $$,
  $$ values ('upheld', 'pending_review') $$, 'the run goes back to review');

-- ===================== QA-029: evidence requests and audits =====================
select pg_temp.act_as(pg_temp.id('962.operator'));
select throws_like($$ select public.request_evidence(pg_temp.sample('962'), 2) $$, '%only data reviewers%',
  'a manufacturer can''t create evidence requests');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.request_evidence(pg_temp.sample('962'), 0) $$, '%between 1 and 168%', 'the time limit is bounded');
insert into t select 'req1', public.request_evidence(pg_temp.sample('962'), 2);
select is(public.request_random_evidence(pg_temp.id('961.program'), 5), 1,
  'random requests pick active samples without an open request');
reset role;
select ok((select code ~ '^[A-Z0-9]{6}$' from public.evidence_requests where id = pg_temp.id('req1')), 'each request carries a one-time code');
-- A photo of the sample, taken in the app after the request (as a completed upload).
insert into public.evidence (run_id, sample_id, kind, storage_path, mime_type, byte_size, sha256, capture_method,
  request_id, uploaded_by, status, received_at)
values (pg_temp.id('962.run'), pg_temp.sample('962'), 'photo', pg_temp.id('962.run') || '/req.jpg', 'image/jpeg', 1000,
  repeat('e', 64), 'in_app', gen_random_uuid(), pg_temp.id('962.operator'), 'received', now()),
       (pg_temp.id('961.run'), pg_temp.sample('961'), 'photo', pg_temp.id('961.run') || '/other.jpg', 'image/jpeg', 1000,
  repeat('f', 64), 'in_app', gen_random_uuid(), pg_temp.id('961.operator'), 'received', now());
insert into t select 'photo962', id from public.evidence where storage_path like '%/req.jpg';
insert into t select 'photo961', id from public.evidence where storage_path like '%/other.jpg';
select pg_temp.act_as(pg_temp.id('962.operator'));
select throws_like($$ select public.answer_evidence_request(pg_temp.id('req1'), pg_temp.id('photo961')) $$,
  '%photo of this sample%', 'a photo of another sample doesn''t answer it');
select lives_ok($$ select public.answer_evidence_request(pg_temp.id('req1'), pg_temp.id('photo962')) $$,
  'the operator answers with a live photo of the sample');
reset role;
select is((select status::text from public.evidence_requests where id = pg_temp.id('req1')), 'answered', 'the request is answered');

-- The random request on 961 runs out of time.
update public.evidence_requests set requested_at = now() - interval '3 hours', due_at = now() - interval '1 hour'
 where run_id = pg_temp.id('961.run');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_like($$ select public.sweep_evidence_requests() $$, '%permission denied%', 'only the worker sweeps requests');
reset role;
set local role service_role;
select is(public.sweep_evidence_requests(), 1, 'the worker expires the request');
select is(public.sweep_evidence_requests(), 0, 'a second sweep changes nothing');
reset role;
select ok((select detail ~ '^Evidence request [A-Z0-9]{6} for FB-961-R001-S01 expired unanswered$' from public.flags
            where run_id = pg_temp.id('961.run') and kind = 'evidence_request_expired'),
  'QA-029: the run is flagged');
select results_eq($$ select kind::text, status::text, opened_by from public.audits where run_id = pg_temp.id('961.run') $$,
  $$ values ('video_call', 'open', null::uuid) $$, 'QA-029: and an audit is opened');
select pg_temp.act_as(pg_temp.id('961.operator'));
select throws_like($$ select public.answer_evidence_request((select id from public.evidence_requests where run_id = pg_temp.id('961.run')), pg_temp.id('photo961')) $$,
  '%expired%', 'an expired request can''t be answered');
select is((select count(*)::int from public.audits), 0, 'audits are not visible to the manufacturer');
select pg_temp.act_as(pg_temp.id('df_expert'));
select throws_like($$ select public.expert_verify_run(pg_temp.id('961.run'), pg_temp.rev('961'), 'verified', 'successful', '') $$,
  '%open audit%', 'a run with an open audit can''t be verified');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select lives_ok($$ select public.close_audit((select id from public.audits where run_id = pg_temp.id('961.run')), false, 'Operator unreachable on the call') $$,
  'the reviewer records the audit result');
reset role;
select is((select count(*)::int from public.flags where run_id = pg_temp.id('961.run') and kind = 'audit_failed'), 1,
  'a failed audit is flagged');

-- ===================== Slack notifications =====================
select results_eq($$ select channel::text, event, link_path from public.notifications
                     where run_id = pg_temp.id('962.run') and event = 'production_logged' $$,
  $$ values ('demo', 'production_logged', '/review/' || pg_temp.id('962.run')) $$,
  'QA-068: a synthetic program''s event goes to the demo channel only');
select is((select channel::text from public.notifications where run_id = pg_temp.id('964.run') and event = 'production_logged'),
  'review', 'a real program''s event goes to the review channel');
select is((select payload from public.notifications where run_id = pg_temp.id('964.run') and event = 'production_logged'),
  '{"manufacturer": "MFR-964", "program": "964", "run": "R001", "flags": 0}'::jsonb,
  'QA-063: the message holds codes and counts only');
select is((select array_agg(distinct event order by event) from public.notifications where run_id = pg_temp.id('961.run')),
  array['correction', 'evidence_request_expired', 'expert_decision', 'production_logged', 'review_decision'],
  'production, review decisions, corrections and expired requests are all notified');
select throws_like($$ insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
                      values ('x', 'review', pg_temp.id('964.program'), 'test', '{"value": 105}', '/review/' || gen_random_uuid()) $$,
  '%notifications_payload_check%', 'QA-063: a payload with anything but codes and counts is refused');
select is((select count(*)::int from public.jobs j join public.notifications n on j.payload ->> 'notification_id' = n.id::text
            where j.type = 'notify.slack'), (select count(*)::int from public.notifications),
  'QA-064: each notification is a queued job');

select pg_temp.act_as(pg_temp.id('964.owner'));
select is((select count(*)::int from public.notifications), 0, 'manufacturers don''t see notifications');
select throws_like($$ select public.notification_to_post(gen_random_uuid()) $$, '%permission denied%',
  'QA-065: nothing about Slack delivery is callable by signed-in users');
reset role;
set local role service_role;
select public.record_notification((select id from public.notifications where run_id = pg_temp.id('964.run') and event = 'production_logged'),
  'sent', 'C-REVIEW', '1700000000.000100');
select public.record_notification((select id from public.notifications where run_id = pg_temp.id('964.run') and event = 'production_logged'),
  'sent', 'C-REVIEW', '1700000000.999999');
select results_eq($$ select slack_ts from public.notifications where run_id = pg_temp.id('964.run') and event = 'production_logged' $$,
  $$ values ('1700000000.000100') $$, 'QA-064: a delivery is recorded once');
reset role;
select is((select thread_ts from public.slack_threads where run_id = pg_temp.id('964.run')), '1700000000.000100',
  'the first post starts the run''s thread');

select * from finish();
rollback;
