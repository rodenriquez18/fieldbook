-- Release contents (spec Dataset Studio step 3, "Choose what goes in"): the designer's choices are
-- recorded on the release, everything is included unless left out, and the build job is queued.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

select plan(3);

select pg_temp.act_as(pg_temp.id('df_designer'));
insert into t values ('all', public.create_dataset_release(pg_temp.id('901.program'), 'fieldbook-release/2',
  '{"version": "1.0"}'));
insert into t values ('lean', public.create_dataset_release(pg_temp.id('901.program'), 'fieldbook-release/2',
  '{"version": "1.1", "include_predictions": false, "include_annotations": false, "include_instruments": false,
    "include_evidence": true}'));
reset role;

select results_eq($$ select include_predictions, include_annotations, include_instruments, include_evidence
                      from public.dataset_releases where id = pg_temp.id('all') $$,
  $$ values (true, true, true, true) $$, 'without a choice, every part is included');
select results_eq($$ select include_predictions, include_annotations, include_instruments, include_evidence
                      from public.dataset_releases where id = pg_temp.id('lean') $$,
  $$ values (false, false, false, true) $$, 'the parts left out are recorded on the release');
select is((select count(*)::int from public.jobs where type = 'release.build'
            and idempotency_key = 'release.build:' || pg_temp.id('lean')), 1, 'the build is queued');

select * from finish();
rollback;
