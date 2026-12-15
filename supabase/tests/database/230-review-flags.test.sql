-- Stage-1 flags added in M15+ (spec: Review and verification > Stage 1) and EC-07.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '971', 'MFR-971');
select pg_temp.slice_fixture('real', '972', 'MFR-972');
select pg_temp.slice_fixture('real', '973', 'MFR-973');
-- Two runs of program 971 (the second allocated to the same assignment).
insert into public.runs (program_id, protocol_version_id, design_condition_id, assignment_id, run_number)
select program_id, protocol_version_id, design_condition_id, assignment_id, 2 from public.runs where id = pg_temp.id('971.run');
insert into t select '971.run2', id from public.runs where program_id = pg_temp.id('971.program') and run_number = 2;

create function pg_temp.ready(p text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  reset role;
end $$;
create function pg_temp.produce(p_run uuid, p_op uuid, p_protocol uuid, p_at timestamptz, p_values jsonb) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(p_op);
  perform public.acknowledge_guidelines(p_protocol);
  perform public.log_production(p_run, gen_random_uuid(), p_at, p_values);
  reset role;
end $$;
select pg_temp.ready('971');
select pg_temp.ready('972');
select pg_temp.ready('973');
select pg_temp.act_as(pg_temp.id('971.owner'));
select public.commit_run(pg_temp.id('971.run'));
select public.commit_run(pg_temp.id('971.run2'));
select pg_temp.act_as(pg_temp.id('972.owner'));
select public.commit_run(pg_temp.id('972.run'));
select pg_temp.act_as(pg_temp.id('973.owner'));
select public.commit_run(pg_temp.id('973.run'));
reset role;

select plan(9);

-- EC-07: more than 3 days back is refused.
select pg_temp.act_as(pg_temp.id('971.operator'));
select public.acknowledge_guidelines(pg_temp.id('971.protocol'));
select throws_ok($$select public.log_production(pg_temp.id('971.run'), gen_random_uuid(), now() - interval '4 days',
  '{"temp": {"value": 25.3}, "thickness": {"value": 101.2}}')$$, '23514', 'production time can be at most 3 days back',
  'EC-07: production more than 3 days back is refused');
reset role;
-- Two days back is accepted and flagged.
select pg_temp.produce(pg_temp.id('971.run'), pg_temp.id('971.operator'), pg_temp.id('971.protocol'),
  now() - interval '2 days', '{"temp": {"value": 25.3}, "thickness": {"value": 101.2}}');
select is((select stage::text from public.runs where id = pg_temp.id('971.run')), 'produced', 'EC-07: two days back is accepted');
select is((select detail from public.flags where run_id = pg_temp.id('971.run') and kind = 'backdated_production'),
  'Logged 48 hours after the production time', 'and flagged as backdated');
-- Logged an hour later is normal: no flag.
select pg_temp.produce(pg_temp.id('972.run'), pg_temp.id('972.operator'), pg_temp.id('972.protocol'),
  now() - interval '1 hour', '{"temp": {"value": 24.6}, "thickness": {"value": 99.1}}');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('972.run') and kind = 'backdated_production'), 0,
  'a log entered an hour after production is not flagged');

-- Identical production values to another run of the same program (at least three numbers).
-- The slice protocol has two production numbers, so each run also gets one extra reading.
insert into public.measurements (run_id, variable_id, stage, value_number, source)
select pg_temp.id(x), (select id from public.variables where protocol_version_id = pg_temp.id('971.protocol')
                        and data_type = 'number' order by key limit 1), 'setup', 3.7, 'manual'
  from unnest(array['971.run', '971.run2']) x;
select pg_temp.produce(pg_temp.id('971.run2'), pg_temp.id('971.operator'), pg_temp.id('971.protocol'),
  now() - interval '1 hour', '{"temp": {"value": 25.3}, "thickness": {"value": 101.2}}');
select is((select detail from public.flags where run_id = pg_temp.id('971.run2') and kind = 'identical_values'),
  'Production values identical to run R001', 'production values identical to another run are flagged');
select is((select count(*)::int from public.flags where run_id = pg_temp.id('972.run') and kind = 'identical_values'), 0,
  'different values are not flagged');

-- Round numbers: every non-zero number (at least five) a multiple of 5.
select is((select count(*)::int from public.flags where kind = 'round_values'), 0, 'runs with ordinary values are not flagged');
select pg_temp.produce(pg_temp.id('973.run'), pg_temp.id('973.operator'), pg_temp.id('973.protocol'),
  now() - interval '1 hour', '{"temp": {"value": 25}, "thickness": {"value": 100}}');
insert into public.measurements (run_id, variable_id, stage, value_number, source)
select pg_temp.id('973.run'), (select id from public.variables where protocol_version_id = pg_temp.id('973.protocol')
                                and data_type = 'number' order by key limit 1), 'setup', x, 'manual'
  from unnest(array[0, 0, 20, 40, 60]) x;
select is((select detail from public.flags where run_id = pg_temp.id('973.run') and kind = 'round_values'),
  'Every number recorded so far (5) is a multiple of 5', 'five round non-zero numbers are flagged (zeros don''t count)');

-- A photo that reached Fieldbook 30 hours after it was taken.
insert into public.evidence (run_id, kind, storage_path, mime_type, byte_size, sha256, capture_method, request_id,
  uploaded_by, status, client_captured_at)
values (pg_temp.id('972.run'), 'photo', pg_temp.id('972.run') || '/late.jpg', 'image/jpeg', 1000, repeat('a', 64), 'in_app',
  gen_random_uuid(), pg_temp.id('972.operator'), 'pending_upload', now() - interval '30 hours');
update public.evidence set status = 'received', received_at = now() where storage_path like '%/late.jpg';
select is((select detail from public.flags where run_id = pg_temp.id('972.run') and kind = 'late_upload'),
  'Reached Fieldbook 30 hours after it was taken', 'a photo received 30 hours after capture is flagged');

select * from finish();
rollback;
