-- Photos and short videos at a step (Sam's process protocol; ADR 0009). A step can require a photo
-- (the scale at weighing) and a short video (the hand squeeze call); they are the run's own photos,
-- taken by the person saving the step, received, attached once. Part of what the expert approves.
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

select plan(12);

alter table public.process_steps disable trigger process_steps_locked;
insert into public.process_steps (protocol_version_id, step_number, instruction, title)
values (pg_temp.id('901.protocol'), 1, 'Weigh and photograph the scale', 'Weigh');
insert into t select 'hash_plain', md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid;
update public.process_steps set photo_required = true where protocol_version_id = pg_temp.id('901.protocol');
insert into public.process_steps (protocol_version_id, step_number, instruction, title, photo_required, video_required)
values (pg_temp.id('901.protocol'), 2, 'Squeeze and call it', 'Hand squeeze call', true, true);
alter table public.process_steps enable trigger process_steps_locked;
select isnt(md5(private.significant_sha256(pg_temp.id('901.protocol')))::uuid, pg_temp.id('hash_plain'),
  'requiring a photo at a step changes what the expert approves');
insert into t select 'weigh', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 1;
insert into t select 'call', id from public.process_steps where protocol_version_id = pg_temp.id('901.protocol') and step_number = 2;

select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;

-- Photos and a video of the run, as sent from the step (one by another operator, one still uploading).
create function pg_temp.ev(p_name text, p_kind public.evidence_kind, p_by uuid, p_received boolean, p_run uuid default null)
returns void language sql as $$
  with e as (
    insert into public.evidence (run_id, kind, storage_path, mime_type, byte_size, sha256, capture_method,
                                 request_id, status, received_at, uploaded_by)
    values (coalesce(p_run, pg_temp.id('901.run')), p_kind, 'x/' || p_name,
            case when p_kind = 'photo' then 'image/jpeg' else 'video/mp4' end, 100,
            repeat('a', 64), 'in_app', gen_random_uuid(),
            case when p_received then 'received' else 'pending_upload' end::public.evidence_status,
            case when p_received then now() end, p_by)
    returning id)
  insert into t select p_name, id from e;
$$;
select pg_temp.ev('scale', 'photo', pg_temp.id('901.operator'), true);
select pg_temp.ev('scale2', 'photo', pg_temp.id('901.operator'), true);
select pg_temp.ev('uploading', 'photo', pg_temp.id('901.operator'), false);
select pg_temp.ev('theirs', 'photo', pg_temp.id('901.owner'), true);
select pg_temp.ev('other_run', 'photo', pg_temp.id('901.operator'), true, pg_temp.id('902.run'));
select pg_temp.ev('squeeze_photo', 'photo', pg_temp.id('901.operator'), true);
select pg_temp.ev('squeeze_video', 'video', pg_temp.id('901.operator'), true);

select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('weigh'), gen_random_uuid(),
                        null, now(), '{}', now(), '', '{}') $$,
  '%step 1: take the photo first%', 'a step that requires a photo needs one');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('weigh'), gen_random_uuid(),
                        null, now(), '{}', now(), '', array[pg_temp.id('uploading')]) $$,
  '%has not finished uploading%', 'a photo still uploading doesn''t count');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('weigh'), gen_random_uuid(),
                        null, now(), '{}', now(), '', array[pg_temp.id('theirs')]) $$,
  '%evidence not found%', 'only the person saving the step attaches their own photos');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('weigh'), gen_random_uuid(),
                        null, now(), '{}', now(), '', array[pg_temp.id('other_run')]) $$,
  '%same run%', 'a photo of another run can''t be attached');
select lives_ok($$ insert into t values ('rec1', public.record_run_step(pg_temp.id('901.run'), pg_temp.id('weigh'),
                     gen_random_uuid(), null, now(), '{}', now(), '', array[pg_temp.id('scale'), pg_temp.id('scale2')])) $$,
  'the weighing step is saved with two photos of the scale');
select is((select count(*)::int from public.run_step_evidence where step_record_id = pg_temp.id('rec1')), 2,
  'both photos are attached to the step');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('call'), gen_random_uuid(),
                        null, now(), '{}', now(), '', array[pg_temp.id('squeeze_photo')]) $$,
  '%step 2: record the short video first%', 'a step that requires a video needs one');
select throws_like($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('call'), gen_random_uuid(),
                        null, now(), '{}', now(), '', array[pg_temp.id('scale'), pg_temp.id('squeeze_video')]) $$,
  '%already attached elsewhere%', 'a photo is attached to one step only');
select lives_ok($$ select public.record_run_step(pg_temp.id('901.run'), pg_temp.id('call'), gen_random_uuid(),
                     null, now(), '{}', now(), '', array[pg_temp.id('squeeze_photo'), pg_temp.id('squeeze_video')]) $$,
  'the call is saved with its photo and video');
reset role;

select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.run_step_evidence), 0, 'another company reads none of the links');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.run_step_evidence), 4, 'Tenkara reviewers read them');
reset role;

select * from finish();
rollback;
