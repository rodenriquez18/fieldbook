-- Excel instrument files: an .xlsx export registers with its own extension, the worker is told its
-- type, and the bucket takes it; other types are still refused.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '943', 'MFR-943');
insert into public.equipment (organization_id, name) values (pg_temp.id('943.org'), 'Mixer logger');
insert into t select 'logger', id from public.equipment where organization_id = pg_temp.id('943.org');
select pg_temp.act_as(pg_temp.id('943.owner'));
select pg_temp.accept(pg_temp.id('943.agreement'));
select public.commit_run(pg_temp.id('943.run'));
reset role;

select plan(6);

select pg_temp.act_as(pg_temp.id('943.operator'));
insert into t select 'xlsx', id from public.register_instrument_file(pg_temp.id('943.run'), gen_random_uuid(),
  pg_temp.id('logger'), 'mixer.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 5563, repeat('c', 64));
insert into t select 'csv', id from public.register_instrument_file(pg_temp.id('943.run'), gen_random_uuid(),
  pg_temp.id('logger'), 'mixer.csv', 'text/csv', 120, repeat('d', 64));
select throws_like($$ select * from public.register_instrument_file(pg_temp.id('943.run'), gen_random_uuid(),
                        pg_temp.id('logger'), 'manual.pdf', 'application/pdf', 120, repeat('e', 64)) $$,
  '%CSV, text or Excel (.xlsx)%', 'other file types are still refused');
reset role;

select ok((select storage_path like '%.xlsx' from public.instrument_files where id = pg_temp.id('xlsx')),
  'an Excel export is stored with the .xlsx extension');
select ok((select storage_path like '%.csv' from public.instrument_files where id = pg_temp.id('csv')),
  'a CSV export is stored as before');

set local role service_role;
select is(public.instrument_parse_context(pg_temp.id('xlsx')) ->> 'mime_type',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'the worker is told the file type');
reset role;

select pg_temp.act_as(pg_temp.id('943.operator'));
select throws_like($$ select public.instrument_parse_context(pg_temp.id('xlsx')) $$,
  '%permission denied%', 'only the worker reads the parse context');
reset role;

select ok((select 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' = any (allowed_mime_types)
             from storage.buckets where id = 'instrument-files'),
  'the instrument bucket takes .xlsx files');

select * from finish();
rollback;
