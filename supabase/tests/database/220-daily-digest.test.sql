-- Optional daily Slack digest (spec: Notifications and payment workflow): counts and a login link
-- only (QA-063), one per program per day, synthetic programs on the demo channel (QA-068).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('real', '991', 'MFR-991');
select pg_temp.slice_fixture('synthetic', '992', 'MFR-992');
select pg_temp.slice_fixture('real', '993', 'MFR-993');

create function pg_temp.produce(p text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.id(p || '.owner'));
  perform pg_temp.accept(pg_temp.id(p || '.agreement'));
  perform public.commit_run(pg_temp.id(p || '.run'));
  perform pg_temp.act_as(pg_temp.id(p || '.operator'));
  perform public.acknowledge_guidelines(pg_temp.id(p || '.protocol'));
  perform public.log_production(pg_temp.id(p || '.run'), gen_random_uuid(), now() - interval '1 hour',
    '{"temp": {"value": 25}, "thickness": {"value": 100}}');
  reset role;
end $$;
select pg_temp.produce('991');
select pg_temp.produce('992');

select plan(9);

select is(public.queue_daily_digest(), 2, 'one digest per program with activity today (993 has none)');
select is(public.queue_daily_digest(), 0, 'queuing again the same day adds nothing');
select is((select payload from public.notifications where event = 'daily_digest' and program_id = pg_temp.id('991.program')),
  '{"program": "991", "submissions": 1, "awaiting_review": 1}'::jsonb, 'the digest carries codes and counts only');
select is((select channel::text from public.notifications where event = 'daily_digest' and program_id = pg_temp.id('991.program')),
  'review', 'a real program''s digest goes to the review channel');
select is((select channel::text from public.notifications where event = 'daily_digest' and program_id = pg_temp.id('992.program')),
  'demo', 'a synthetic program''s digest goes to the demo channel only (QA-068)');
select is((select count(*)::int from public.jobs j join public.notifications n on j.payload ->> 'notification_id' = n.id::text
            where n.event = 'daily_digest'), 2, 'each digest is queued for posting once');
select throws_ok($$insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
  values ('x', 'review', pg_temp.id('991.program'), 'daily_digest', '{"submissions": "values: 25 C"}', '/programs/' || pg_temp.id('991.program'))$$,
  '23514', null, 'a count key can''t carry text (QA-063)');
select pg_temp.act_as(pg_temp.id('df_reviewer'));
select throws_ok($$select public.queue_daily_digest()$$, '42501', null, 'only the worker queues digests');
reset role;
update public.programs set status = 'closed', closed_at = now() where id = pg_temp.id('991.program');
delete from public.notifications where event = 'daily_digest';
select is(public.queue_daily_digest(), 1, 'closed programs get no digest');

select * from finish();
rollback;
