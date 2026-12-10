-- M1.4 job queue (ADR 0002). Spec: Architecture and background jobs; EC-58; QA-046 (database part).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(30);

create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert, update on t to authenticated, anon, service_role;
insert into t values ('df', pg_temp.create_org('datafield', 'DATAFIELD')),
                     ('a',  pg_temp.create_org('manufacturer', 'MFR-001'));
insert into t values ('df_admin',   pg_temp.create_user('admin@datafield.example.test')),
                     ('a_operator', pg_temp.create_user('operator@mfr-001.example.test'));
select pg_temp.add_member((select id from t where name = 'df_admin'),   (select id from t where name = 'df'), '{admin}');
select pg_temp.add_member((select id from t where name = 'a_operator'), (select id from t where name = 'a'),  '{operator}');

-- Start from an empty queue (rolled back at the end), so jobs left by other suites, such as the
-- worker integration tests, can never be claimed here.
delete from public.jobs;

-- Act as the worker (service role).
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- ===================== Enqueue =====================
insert into t values ('j1', public.enqueue_job('test.echo', 'echo:1', '{"n": 1}'));
select is(public.enqueue_job('test.echo', 'echo:1', '{"n": 999}'), (select id from t where name = 'j1'),
  'enqueuing the same idempotency key twice returns the same job');
select is((select count(*)::int from public.jobs where idempotency_key = 'echo:1'), 1,
  'and creates only one row');
select throws_ok($$select public.enqueue_job('Bad Type', 'x:1')$$, '23514', null,
  'job types are lowercase dotted names');

-- ===================== Claim, lease, complete =====================
select is((select id from public.claim_job('worker-1')), (select id from t where name = 'j1'),
  'a due job is claimed');
select is((select status::text || '/' || attempts from public.jobs where id = (select id from t where name = 'j1')),
  'running/1', 'claiming marks it running and counts the attempt');
select ok((select locked_until > now() and locked_by = 'worker-1' from public.jobs where id = (select id from t where name = 'j1')),
  'the claim holds a lease for the worker');
select is_empty($$select * from public.claim_job('worker-2')$$,
  'a job under a live lease cannot be claimed by another worker');
select is(public.complete_job((select id from t where name = 'j1'), 'worker-2'), false,
  'another worker cannot complete a job it does not hold');
select is(public.complete_job((select id from t where name = 'j1'), 'worker-1'), true,
  'the lease holder completes the job');
select is((select status::text from public.jobs where id = (select id from t where name = 'j1')), 'succeeded',
  'the job is succeeded');
select is_empty($$select * from public.claim_job('worker-1')$$, 'a succeeded job is never claimed again');

-- ===================== Retry with backoff, then dead letter =====================
insert into t values ('j2', public.enqueue_job('test.flaky', 'flaky:1', '{}', 2));
select is((select id from public.claim_job('worker-1')), (select id from t where name = 'j2'), 'flaky job claimed');
select is(public.fail_job((select id from t where name = 'j2'), 'worker-1', 'boom 1')::text, 'failed',
  'a failed attempt with attempts left is retried later');
select ok((select run_after > now() + interval '7 seconds' and last_error = 'boom 1'
           from public.jobs where id = (select id from t where name = 'j2')),
  'the retry is delayed by backoff and the error is saved');
select is_empty($$select * from public.claim_job('worker-1')$$, 'it is not claimable before its backoff ends');
update public.jobs set run_after = now() - interval '1 second' where id = (select id from t where name = 'j2');
select is((select id from public.claim_job('worker-1')), (select id from t where name = 'j2'),
  'after the backoff it is claimed again');
select is(public.fail_job((select id from t where name = 'j2'), 'worker-1', 'boom 2')::text, 'dead',
  'failing the last attempt dead-letters the job');
select ok((select finished_at is not null and last_error = 'boom 2' from public.jobs
           where id = (select id from t where name = 'j2')), 'the dead job keeps its last error');

-- ===================== Timeout: crashed worker's lease expires =====================
insert into t values ('j3', public.enqueue_job('test.slow', 'slow:1', '{}', 3, 60));
select is((select id from public.claim_job('worker-crashed')), (select id from t where name = 'j3'), 'slow job claimed');
update public.jobs set locked_until = now() - interval '1 second' where id = (select id from t where name = 'j3');
select is((select attempts from public.claim_job('worker-2')), 2,
  'after the lease expires another worker reclaims it as a new attempt (EC-58)');
select is(public.complete_job((select id from t where name = 'j3'), 'worker-crashed'), false,
  'the crashed worker can no longer complete it');

insert into t values ('j4', public.enqueue_job('test.slow', 'slow:2', '{}', 1, 60));
select is((select id from public.claim_job('worker-1')), (select id from t where name = 'j4'), 'single-attempt job claimed');
update public.jobs set locked_until = now() - interval '1 second' where id = (select id from t where name = 'j4');
select is_empty($$select * from public.claim_job('worker-2') where id = (select id from t where name = 'j4')$$,
  'an expired lease on the final attempt is not reclaimed');
select is((select status::text from public.jobs where id = (select id from t where name = 'j4')), 'dead',
  'it is dead-lettered instead');

-- ===================== Effects are recorded once (QA-046, database part) =====================
select is(public.record_job_effect((select id from t where name = 'j3'), 'email.sent'), true,
  'the first record of an effect succeeds');
select is(public.record_job_effect((select id from t where name = 'j3'), 'email.sent'), false,
  'recording the same effect again reports it was already done');
reset role;

-- ===================== Manual retry and access =====================
select pg_temp.act_as((select id from t where name = 'a_operator'));
select throws_ok(format('select public.retry_dead_job(%L)', (select id from t where name = 'j2')),
  '42501', null, 'a manufacturer user cannot retry jobs');
select is_empty('select 1 from public.jobs', 'a manufacturer user sees no jobs');
reset role;

select pg_temp.act_as((select id from t where name = 'df_admin'));
select is(public.retry_dead_job((select id from t where name = 'j2')), true,
  'a Datafield admin can retry a dead job');
reset role;
select ok((select status = 'queued' and attempts = 0 from public.jobs where id = (select id from t where name = 'j2'))
          and exists (select 1 from public.audit_log where action = 'jobs.retried'
                      and entity_id = (select id::text from t where name = 'j2')),
  'the retried job is queued again and the retry is audited');

select * from finish();
rollback;
