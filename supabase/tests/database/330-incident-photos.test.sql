-- Production and incident photos (spec Data model; Incidents and safety): a run-level photo needs no
-- sample check-in; the operator who took it links it to an incident on the same run.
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

create function pg_temp.photo(p_name text, p_who text, p_run text, p_sample uuid default null) returns uuid
language plpgsql as $$
declare
  v uuid;
begin
  perform pg_temp.act_as(pg_temp.id(p_who));
  select evidence_id into v from public.register_evidence(gen_random_uuid(), pg_temp.id(p_run || '.run'), p_sample, null,
    'photo', 'image/jpeg', 2000000, md5(p_name) || md5(p_name), 2000, 1500, 'in_app',
    '{"brightness": 120, "dark_share": 0, "bright_share": 0, "long_edge": 2000}', null, now(), gen_random_uuid(), 'test');
  reset role;
  insert into t values (p_name, v);
  return v;
end $$;
select pg_temp.act_as(pg_temp.id('901.owner'));
select pg_temp.accept(pg_temp.id('901.agreement'));
select public.commit_run(pg_temp.id('901.run'));
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select pg_temp.accept(pg_temp.id('902.agreement'));
select public.commit_run(pg_temp.id('902.run'));
reset role;

select plan(8);

select lives_ok($$ select pg_temp.photo('production', '901.operator', '901') $$,
  'a production photo is run-level evidence: no sample check-in needed');
select pg_temp.act_as(pg_temp.id('901.operator'));
insert into t values ('incident', public.report_incident(pg_temp.id('901.run'), gen_random_uuid(), 'Solvent spill near line 2', 'Line stopped and cleaned', false));
reset role;
select pg_temp.photo('incident_photo', '901.operator', '901');
select pg_temp.photo('other_run_photo', '902.operator', '902');
select pg_temp.photo('owner_photo', '901.owner', '901');

select pg_temp.act_as(pg_temp.id('901.operator'));
select lives_ok($$ select public.attach_incident_evidence(pg_temp.id('incident'), pg_temp.id('incident_photo')) $$,
  'the operator links their photo to the incident');
select lives_ok($$ select public.attach_incident_evidence(pg_temp.id('incident'), pg_temp.id('incident_photo')) $$,
  'linking twice is harmless (retries)');
select throws_like($$ select public.attach_incident_evidence(pg_temp.id('incident'), pg_temp.id('owner_photo')) $$,
  '%evidence not found%', 'only the person who took the photo links it');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select throws_like($$ select public.attach_incident_evidence(pg_temp.id('incident'), pg_temp.id('other_run_photo')) $$,
  '%incident not found%', 'another company can''t touch the incident');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.incident_evidence where incident_id = pg_temp.id('incident')), 1,
  'the company sees the incident''s photo');
reset role;
select pg_temp.act_as(pg_temp.id('902.operator'));
select is((select count(*)::int from public.incident_evidence), 0, 'another company sees none');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.incident_evidence), 1, 'Datafield reviewers see it');
reset role;

select * from finish();
rollback;
