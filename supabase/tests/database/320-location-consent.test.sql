-- Photo location with consent (spec Evidence capture): off by default; a program can require it,
-- and it is collected only once the manufacturer's company owner consents. Coordinates are visible
-- to Datafield staff only; a photo arriving without the required location is flagged.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

-- A committed run and a registered photo the operator can locate.
create function pg_temp.photo(p_name text) returns uuid
language plpgsql as $$
declare
  v uuid;
begin
  perform pg_temp.act_as(pg_temp.id('901.operator'));
  select evidence_id into v from public.register_evidence(gen_random_uuid(), pg_temp.id('901.run'), null, null,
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

select plan(13);

-- ===================== Off by default =====================
select pg_temp.photo('p1');
select pg_temp.act_as(pg_temp.id('901.operator'));
select is(public.run_location_wanted(pg_temp.id('901.run')), false, 'location is off by default');
select throws_like($$ select public.record_evidence_location(pg_temp.id('p1'), 14.5, 121.0, 10) $$,
  '%not collected%', 'no location is stored when the program doesn''t ask for it');
reset role;

-- ===================== Required, but no consent yet =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.set_location_requirement(pg_temp.id('901.program'), true) $$,
  '%only Datafield designers%', 'a manufacturer can''t change what a program collects');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select lives_ok($$ select public.set_location_requirement(pg_temp.id('901.program'), true) $$,
  'a designer makes the program require photo location');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is(public.run_location_wanted(pg_temp.id('901.run')), false, 'without consent, location is still not collected');
select throws_like($$ select public.set_location_consent(pg_temp.id('901.assignment'), true) $$,
  '%only the company owner%', 'an operator can''t consent for the company');
reset role;

-- ===================== Consent =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select lives_ok($$ select public.set_location_consent(pg_temp.id('901.assignment'), true) $$,
  'the company owner consents');
reset role;
select pg_temp.photo('p2');
select pg_temp.act_as(pg_temp.id('901.operator'));
select is(public.run_location_wanted(pg_temp.id('901.run')), true, 'with consent, the capture screen asks for location');
select lives_ok($$ select public.record_evidence_location(pg_temp.id('p2'), 14.5995123, 120.9842456, 12.34) $$,
  'the uploader records where the photo was taken');
select is((select count(*)::int from public.evidence_locations), 0, 'manufacturers can''t read coordinates');
reset role;
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select results_eq($$ select latitude, longitude, accuracy_m from public.evidence_locations where evidence_id = pg_temp.id('p2') $$,
  $$ values (14.599512::numeric(9,6), 120.984246::numeric(9,6), 12.3::numeric(10,1)) $$,
  'Datafield staff read the stored location, rounded');
reset role;

-- ===================== Missing location is flagged =====================
select pg_temp.photo('p3');
update public.evidence set status = 'received', received_at = now() where id in (pg_temp.id('p2'), pg_temp.id('p3'));
select is((select count(*)::int from public.flags where run_id = pg_temp.id('901.run') and kind = 'location_missing'), 1,
  'only the photo without its required location is flagged');

-- ===================== Withdrawal =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select public.set_location_consent(pg_temp.id('901.assignment'), false);
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is(public.run_location_wanted(pg_temp.id('901.run')), false, 'withdrawing consent stops collection at once');
reset role;

select * from finish();
rollback;
