-- The device and connectivity test: anyone who records work for a company records measured tests for
-- it; results are kept unchanged, are seen by the company and Tenkara staff only, and an "other" area
-- must be named.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '946', 'MFR-946');
select pg_temp.slice_fixture('synthetic', '947', 'MFR-947');

create function pg_temp.test(p_org uuid, p jsonb) returns uuid language sql as $$
  select public.record_device_test(p_org, '{"device": "Synthetic phone", "camera_ok": true, "upload_ok": true,
    "upload_kbps": 8000, "latency_ms": 80, "photo_quality": {"brightness": 120}}'::jsonb || p)
$$;

select plan(8);

select pg_temp.act_as(pg_temp.id('946.operator'));
select isnt(pg_temp.test(pg_temp.id('946.org'), '{"area": "production"}'), null,
  'an operator records a test from the production area');
select isnt(pg_temp.test(pg_temp.id('946.org'), '{"area": "storage", "upload_ok": false, "upload_kbps": 300}'), null,
  'a slow upload is recorded as it was');
select throws_like($$ select pg_temp.test(pg_temp.id('946.org'), '{"area": "other"}') $$,
  '%device_tests_check%', 'another area must be named');
select throws_like($$ select pg_temp.test(pg_temp.id('947.org'), '{"area": "production"}') $$,
  '%only people of this company%', 'nobody records tests for another company');
select throws_like($$ update public.device_tests set upload_ok = true $$, '%permission denied%',
  'results are never changed');
reset role;

select is((select array_agg(area || ':' || upload_kbps order by area) from public.device_tests
            where organization_id = pg_temp.id('946.org')), array['production:8000', 'storage:300'],
  'both results are kept, with the measurements');
select pg_temp.act_as(pg_temp.id('947.owner'));
select is((select count(*)::int from public.device_tests), 0, 'another company can''t see them');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select is((select count(*)::int from public.device_tests), 2, 'Tenkara staff can');
reset role;

select * from finish();
rollback;
