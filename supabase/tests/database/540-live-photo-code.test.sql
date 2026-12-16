-- Claude reads the one-time code in live photos: answering a random evidence request queues
-- Claude's code check for that photo; a missing or different code flags the run for the reviewer;
-- the right code, and ordinary photo checks, don't.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '945', 'MFR-945');
select pg_temp.act_as(pg_temp.id('945.owner'));
select pg_temp.accept(pg_temp.id('945.agreement'));
select public.commit_run(pg_temp.id('945.run'));
reset role;
select pg_temp.act_as(pg_temp.id('945.operator'));
select public.log_production(pg_temp.id('945.run'), gen_random_uuid(), now() - interval '1 hour',
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
select public.scan_sample('FB-945-R001-S01', 'camera');
reset role;
insert into t select 'sample', id from public.samples where run_id = pg_temp.id('945.run') limit 1;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
insert into t select 'req', public.request_evidence(pg_temp.id('sample'), 2);
reset role;
create function pg_temp.photo(p_name text) returns uuid
language sql as $$
  insert into public.evidence (run_id, sample_id, kind, storage_path, mime_type, byte_size, sha256, capture_method,
    request_id, uploaded_by, status, received_at)
  values (pg_temp.id('945.run'), pg_temp.id('sample'), 'photo', pg_temp.id('945.run') || '/' || p_name || '.jpg',
    'image/jpeg', 1000, md5(p_name) || md5(p_name), 'in_app', gen_random_uuid(), pg_temp.id('945.operator'),
    'received', now() + interval '1 second')
  returning id
$$;
insert into t values ('live', pg_temp.photo('live')), ('other', pg_temp.photo('other'));
create function pg_temp.review(p_evidence uuid, p_prompt text, p_result jsonb) returns uuid
language sql as $$
  select public.record_ai_review(p_evidence, 'completed', 'claude-opus-5-5', 'claude-opus-5-5', p_prompt,
    '{"label_visible": true, "label_matches": true, "image_problems": []}'::jsonb || p_result, '')
$$;
create function pg_temp.code_flags() returns int
language sql as $$ select count(*)::int from public.flags where run_id = pg_temp.id('945.run') and kind = 'ai_code_mismatch' $$;

select plan(6);

select pg_temp.act_as(pg_temp.id('945.operator'));
select public.answer_evidence_request(pg_temp.id('req'), pg_temp.id('live'));
reset role;
select is((select count(*)::int from public.jobs where type = 'evidence.ai_review'
             and payload ->> 'evidence_id' = pg_temp.id('live')::text and (payload ->> 'live_code')::boolean),
  1, 'answering the request queues Claude''s check of the one-time code');

set local role service_role;
select pg_temp.review(pg_temp.id('live'), 'evidence-review/v1', '{}');
reset role;
select is(pg_temp.code_flags(), 0, 'the ordinary photo check doesn''t look for a code');

set local role service_role;
select pg_temp.review(pg_temp.id('live'), 'live-photo-review/v1', '{"code_text": "K7Q2ZB", "code_matches": false}');
reset role;
select is(pg_temp.code_flags(), 1, 'a different code flags the run');
select ok((select detail like '%different one-time code: K7Q2ZB' from public.flags
            where run_id = pg_temp.id('945.run') and kind = 'ai_code_mismatch'), 'with what Claude read');

set local role service_role;
select pg_temp.review(pg_temp.id('other'), 'live-photo-review/v1', '{"code_text": "", "code_matches": null}');
select pg_temp.review(pg_temp.id('other'), 'live-photo-review/v2', '{"code_text": "AAAAAA", "code_matches": true}');
reset role;
select is(pg_temp.code_flags(), 2, 'an unreadable code flags the run too; the right one doesn''t');

select pg_temp.act_as(pg_temp.id('945.operator'));
select throws_like($$ select pg_temp.review(pg_temp.id('live'), 'live-photo-review/x', '{"code_matches": true}') $$,
  '%permission denied%', 'only the worker records Claude''s checks');
reset role;

select * from finish();
rollback;
