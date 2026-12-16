-- The sample's label in photos: at a check-in that requires it, a photo without the label fails the
-- quality check (retake, or keep with a reason and a flag); a photo showing another sample's label
-- always fails; the right label passes; requiring the label is part of what the expert approves.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '944', 'MFR-944');
alter table public.observation_templates disable trigger observation_templates_locked;
update public.observation_templates set label_in_photo = true
 where protocol_version_id = pg_temp.id('944.protocol') and day_offset = 0;
alter table public.observation_templates enable trigger observation_templates_locked;
select pg_temp.act_as(pg_temp.id('944.owner'));
select pg_temp.accept(pg_temp.id('944.agreement'));
select public.commit_run(pg_temp.id('944.run'));
reset role;
select pg_temp.act_as(pg_temp.id('944.operator'));
select public.log_production(pg_temp.id('944.run'), gen_random_uuid(), now(),
  '{"temp": {"value": 25}, "thickness": {"value": 100}}');
reset role;
insert into t select 'sample', id from public.samples where run_id = pg_temp.id('944.run');
insert into t select 'obs0', id from public.observations where run_id = pg_temp.id('944.run') and day_offset = 0;

create function pg_temp.photo(p_sample uuid, p_obs uuid, p_quality jsonb, p_reason text default null) returns uuid
language sql as $$
  select evidence_id from public.register_evidence(gen_random_uuid(), pg_temp.id('944.run'), p_sample, p_obs,
    'photo', 'image/jpeg', 4000000, md5(random()::text) || md5(random()::text), 2000, 1500, 'in_app',
    '{"brightness": 120, "dark_share": 0, "bright_share": 0, "long_edge": 2000}'::jsonb || p_quality,
    p_reason, now(), gen_random_uuid(), 'test')
$$;

select plan(8);

select pg_temp.act_as(pg_temp.id('944.operator'));
select throws_like($$ select pg_temp.photo(pg_temp.id('sample'), pg_temp.id('obs0'), '{}') $$,
  '%no_label%', 'at a check-in that requires it, a photo without the label fails the check');
select isnt(pg_temp.photo(pg_temp.id('sample'), pg_temp.id('obs0'), '{}', 'Label fell off; reprint ordered'), null,
  'it can be kept with a reason');
select throws_like($$ select pg_temp.photo(pg_temp.id('sample'), pg_temp.id('obs0'), '{"label_code": "FB-944-R001-S09"}') $$,
  '%wrong_label%', 'another sample''s label fails the check');
select throws_like($$ select pg_temp.photo(pg_temp.id('sample'), null, '{"label_code": "FB-999-R001-S01"}') $$,
  '%wrong_label%', 'even where the label isn''t required');
select isnt(pg_temp.photo(pg_temp.id('sample'), pg_temp.id('obs0'), '{"label_code": "FB-944-R001-S01"}'), null,
  'the right label passes');
select isnt(pg_temp.photo(null, null, '{"label_code": "anything"}'), null,
  'a production photo (no sample) is not label-checked');
reset role;
select is((select count(*)::int from public.flags where run_id = pg_temp.id('944.run') and kind = 'photo_quality_override'
             and detail like 'no_label: Label fell off%'), 1, 'the kept photo is flagged with the reason');

select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t values ('v2', public.create_protocol_version(pg_temp.id('944.program')));
reset role;
insert into t values ('hash1', md5(private.significant_sha256(pg_temp.id('v2')))::uuid);
select pg_temp.act_as(pg_temp.id('df_designer'));
update public.observation_templates set label_in_photo = false where protocol_version_id = pg_temp.id('v2') and day_offset = 0;
reset role;
select isnt(md5(private.significant_sha256(pg_temp.id('v2')))::uuid, pg_temp.id('hash1'),
  'changing the label requirement needs the expert''s approval again');

select * from finish();
rollback;
