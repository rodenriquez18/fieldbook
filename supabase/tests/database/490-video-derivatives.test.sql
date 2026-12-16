-- Video evidence, part 2: the worker records a scrubbed copy and three frames, the video then goes
-- to Claude's check (once), the derivatives bucket takes scrubbed videos, and only the worker
-- (service role) may record processing.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '942', 'MFR-942');
select pg_temp.act_as(pg_temp.id('942.owner'));
select pg_temp.accept(pg_temp.id('942.agreement'));
select public.commit_run(pg_temp.id('942.run'));
reset role;
select pg_temp.act_as(pg_temp.id('942.operator'));
select public.log_production(pg_temp.id('942.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
insert into t select 'sample', id from public.samples where run_id = pg_temp.id('942.run');

create function pg_temp.register(p_kind public.evidence_kind, p_mime text, p_quality jsonb) returns uuid
language sql as $$
  select evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('942.run'), pg_temp.id('sample'),
    null, p_kind, p_mime, 4000000, md5(random()::text) || md5(random()::text), 1280, 720, 'in_app',
    p_quality, null, now(), gen_random_uuid(), 'test')
$$;
create function pg_temp.derivative(p_kind text, p_ext text) returns jsonb
language sql as $$
  select jsonb_build_object('kind', p_kind, 'storage_path', gen_random_uuid()::text || '/' || p_kind || '.' || p_ext,
    'width', 1280, 'height', 720, 'byte_size', 1000, 'sha256', md5(random()::text) || md5(random()::text))
$$;
create function pg_temp.review_jobs(p_evidence uuid) returns int
language sql as $$
  select count(*)::int from public.jobs where type = 'evidence.ai_review' and payload ->> 'evidence_id' = p_evidence::text
$$;

select plan(8);

select pg_temp.act_as(pg_temp.id('942.operator'));
insert into t values ('video', pg_temp.register('video', 'video/webm', '{"duration_s": 8}'));
reset role;
select pg_temp.fake_upload(pg_temp.id('video'));
select pg_temp.act_as(pg_temp.id('942.operator'));
select public.confirm_evidence(pg_temp.id('video'));
reset role;

select is(pg_temp.review_jobs(pg_temp.id('video')), 0, 'a video is not checked before its frames exist');

-- Only the worker records processing.
select pg_temp.act_as(pg_temp.id('942.operator'));
select throws_like($$ select public.record_evidence_processing(pg_temp.id('video'), repeat('0', 64), '{}', '[]') $$,
  '%permission denied%', 'an operator cannot record processing');
reset role;

set local role service_role;
select lives_ok(format($$ select public.record_evidence_processing(%L, (select sha256 from public.evidence where id = %L),
    '{"duration_s": 8.02, "width": 1280, "height": 720, "codec": "vp8"}',
    jsonb_build_array(pg_temp.derivative('scrubbed', 'webm'), pg_temp.derivative('frame_1', 'jpg'),
                      pg_temp.derivative('frame_2', 'jpg'), pg_temp.derivative('frame_3', 'jpg'))) $$,
    pg_temp.id('video'), pg_temp.id('video')),
  'the worker records the scrubbed copy and three frames');
reset role;
select is((select array_agg(kind order by kind) from public.evidence_derivatives where evidence_id = pg_temp.id('video')),
  array['frame_1', 'frame_2', 'frame_3', 'scrubbed'], 'four derivatives are kept');
select is(pg_temp.review_jobs(pg_temp.id('video')), 1, 'the video goes to Claude''s check on its frames');

-- A repeat (the job retried) changes nothing and queues no second check.
set local role service_role;
select public.record_evidence_processing(pg_temp.id('video'), (select sha256 from public.evidence where id = pg_temp.id('video')),
  '{"duration_s": 8.02}', jsonb_build_array(pg_temp.derivative('frame_2', 'jpg')));
reset role;
select is(pg_temp.review_jobs(pg_temp.id('video')), 1, 'a retried job queues no second check');

select throws_like($$ insert into public.evidence_derivatives (evidence_id, kind, storage_path, width, height, byte_size, sha256)
    values (pg_temp.id('video'), 'frame_4', 'x/frame_4.jpg', 1, 1, 1, repeat('a', 64)) $$,
  '%evidence_derivatives_kind_check%', 'only the known derivative kinds');

select ok((select allowed_mime_types @> array['video/webm', 'video/mp4'] and file_size_limit = 52428800
             from storage.buckets where id = 'evidence-derivatives'),
  'the derivatives bucket takes scrubbed videos up to 50 MB');

select * from finish();
rollback;
