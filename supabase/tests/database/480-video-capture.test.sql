-- Video capture, part 1: a required video at an observation, kind and file type agree, an in-app
-- video is at most a minute, and requiring a video changes what the expert approved.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '941', 'MFR-941');
alter table public.observation_templates disable trigger observation_templates_locked;
update public.observation_templates set video_required = true
 where protocol_version_id = pg_temp.id('941.protocol') and day_offset = 0;
alter table public.observation_templates enable trigger observation_templates_locked;
select pg_temp.act_as(pg_temp.id('941.owner'));
select pg_temp.accept(pg_temp.id('941.agreement'));
select public.commit_run(pg_temp.id('941.run'));
reset role;
select pg_temp.act_as(pg_temp.id('941.operator'));
select public.log_production(pg_temp.id('941.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
insert into t select 'sample', id from public.samples where run_id = pg_temp.id('941.run');
insert into t select 'obs0', id from public.observations where run_id = pg_temp.id('941.run') and day_offset = 0;

create function pg_temp.register(p_kind public.evidence_kind, p_mime text, p_quality jsonb) returns uuid
language sql as $$
  select evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('941.run'), pg_temp.id('sample'),
    pg_temp.id('obs0'), p_kind, p_mime, 4000000, md5(random()::text) || md5(random()::text), 1280, 720, 'in_app',
    p_quality, null, now(), gen_random_uuid(), 'test')
$$;

select plan(8);

select pg_temp.act_as(pg_temp.id('941.operator'));
select throws_like($$ select pg_temp.register('video', 'image/jpeg', '{"duration_s": 10}') $$,
  '%a video must be a video file%', 'a video must be a video file');
select throws_like($$ select pg_temp.register('photo', 'video/mp4', '{}') $$,
  '%a photo must be an image file%', 'a photo must be an image');
select throws_like($$ select pg_temp.register('video', 'video/mp4', '{"duration_s": 95}') $$,
  '%60 seconds long%', 'an in-app video is at most a minute');
insert into t values ('video', pg_temp.register('video', 'video/webm', '{"duration_s": 12.4}'));
select isnt(pg_temp.id('video'), null, 'a 12-second 720p clip registers');
insert into t values ('photo', pg_temp.register('photo', 'image/jpeg',
  '{"brightness": 120, "dark_share": 0, "bright_share": 0, "long_edge": 2000}'));
reset role;
select pg_temp.fake_upload(pg_temp.id('photo'));
select pg_temp.act_as(pg_temp.id('941.operator'));
select public.confirm_evidence(pg_temp.id('photo'));
select public.scan_sample('FB-941-R001-S01', 'camera');
select throws_like($$ select public.submit_observation(pg_temp.id('obs0'), gen_random_uuid(), 'camera',
                        '{"blistering": {"value": false}, "rating": {"value": 1}}') $$,
  '%record the required video%', 'an observation that requires a video needs one');
reset role;
select pg_temp.fake_upload(pg_temp.id('video'));
select pg_temp.act_as(pg_temp.id('941.operator'));
select public.confirm_evidence(pg_temp.id('video'));
select lives_ok($$ select public.submit_observation(pg_temp.id('obs0'), gen_random_uuid(), 'camera',
                     '{"blistering": {"value": false}, "rating": {"value": 1}}') $$,
  'with the video received, it is submitted');
reset role;

-- Requiring a video is part of what the expert approves.
select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t values ('v2', public.create_protocol_version(pg_temp.id('941.program')));
reset role;
insert into t values ('hash1', md5(private.significant_sha256(pg_temp.id('v2')))::uuid);
select pg_temp.act_as(pg_temp.id('df_designer'));
update public.observation_templates set video_required = false where protocol_version_id = pg_temp.id('v2') and day_offset = 0;
reset role;
select isnt(md5(private.significant_sha256(pg_temp.id('v2')))::uuid, pg_temp.id('hash1'),
  'changing a video requirement needs the expert''s approval again');
select is((select count(*)::int from public.observation_templates where protocol_version_id = pg_temp.id('v2') and video_required), 0,
  'a new version copies the requirement and the designer can change it on the draft');

select * from finish();
rollback;
