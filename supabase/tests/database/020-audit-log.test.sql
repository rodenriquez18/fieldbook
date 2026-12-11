-- M1.3 append-only audit log. QA-050: deleting approved audit history is blocked.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(22);

create temp table t (name text primary key, id uuid) on commit drop;
grant select on t to authenticated, anon, service_role;
insert into t values
  ('df', pg_temp.create_org('datafield', 'DATAFIELD')),
  ('a',  pg_temp.create_org('manufacturer', 'MFR-001'));
insert into t values
  ('df_admin',    pg_temp.create_user('admin@datafield.example.test')),
  ('df_reviewer', pg_temp.create_user('reviewer@datafield.example.test')),
  ('a_operator',  pg_temp.create_user('operator@mfr-001.example.test'));
select pg_temp.add_member((select id from t where name = 'df_admin'),    (select id from t where name = 'df'), '{admin}');
select pg_temp.add_member((select id from t where name = 'df_reviewer'), (select id from t where name = 'df'), '{data_reviewer}');
select pg_temp.add_member((select id from t where name = 'a_operator'),  (select id from t where name = 'a'),  '{operator}');

-- ===================== Automatic events =====================
select ok(exists (select 1 from public.audit_log where action = 'organizations.inserted'
                  and entity_id = (select id::text from t where name = 'a')),
  'creating an organisation is audited as organizations.inserted');
select ok(exists (select 1 from public.audit_log where action = 'memberships.inserted'
                  and organization_id = (select id from t where name = 'a')),
  'creating a membership is audited with its organisation');
select ok(exists (select 1 from public.audit_log where action = 'membership_roles.inserted'
                  and details -> 'new' ->> 'role' = 'operator'),
  'granting a role is audited with the role');

update public.memberships set status = 'disabled', disabled_at = now()
  where user_id = (select id from t where name = 'a_operator');
select ok(exists (select 1 from public.audit_log where action = 'memberships.updated'
                  and details -> 'old' ->> 'status' = 'active'
                  and details -> 'new' ->> 'status' = 'disabled'),
  'disabling a membership is audited with old and new status');

update public.memberships set status = status
  where user_id = (select id from t where name = 'a_operator');
select is((select count(*)::int from public.audit_log where action = 'memberships.updated'
            and entity_id = (select m.id::text from public.memberships m
                             where m.user_id = (select id from t where name = 'a_operator'))), 1,
  'a no-op update writes no event');

insert into public.invites (organization_id, email, roles, token_hash)
values ((select id from t where name = 'a'), 'new@mfr-001.example.test', '{operator}',
        decode(repeat('ab', 32), 'hex'));
select ok(exists (select 1 from public.audit_log where action = 'invites.inserted'),
  'creating an invite is audited');
select ok(not exists (select 1 from public.audit_log where details::text like '%token_hash%'),
  'the invite token hash never reaches the audit log');

-- Only this test's own events (same transaction, so the same now()): explicit server events such
-- as runs.time_simulated, written by other suites, are named differently on purpose.
select ok((select bool_and(action ~ '^[a-z_]+\.(inserted|updated|deleted)$') from public.audit_log
           where occurred_at = now()),
  'automatic actions are named <table>.inserted|updated|deleted');

-- ===================== Append-only for every role (QA-050) =====================
select throws_ok('update public.audit_log set action = ''x.y''', '42501', null,
  'postgres cannot update audit history');
select throws_ok('delete from public.audit_log', '42501', null,
  'postgres cannot delete audit history');
select throws_ok('truncate public.audit_log', '42501', null,
  'postgres cannot truncate audit history');

set local role service_role;
select throws_ok('delete from public.audit_log', '42501', null,
  'the service role (server, worker) cannot delete audit history');
select throws_ok('update public.audit_log set details = ''{}''', '42501', null,
  'the service role cannot rewrite audit history');
select lives_ok(
  format($$select public.write_audit_event(%L, 'payment.approved', 'payment', 'P-1', %L, '{"amount_minor": 100000}')$$,
         (select id from t where name = 'df_admin'), (select id from t where name = 'a')),
  'the server can record an event for a server action');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'payment.approved'
                  and actor_id = (select id from t where name = 'df_admin')),
  'a server event records the acting user');
select throws_ok(
  $$select public.write_audit_event(null, 'Not A Valid Action', 'x', null)$$,
  '23514', null, 'malformed action names are rejected');

-- ===================== Access through the API =====================
select pg_temp.act_as((select id from t where name = 'df_admin'));
select ok((select count(*) from public.audit_log) > 0, 'a Datafield admin can read the audit log');
select throws_ok('delete from public.audit_log', '42501', null,
  'a Datafield admin cannot delete audit history (QA-050)');
reset role;

select pg_temp.act_as((select id from t where name = 'df_reviewer'));
select is_empty('select 1 from public.audit_log', 'a reviewer (not admin) sees no audit events');
reset role;

select pg_temp.act_as((select id from t where name = 'df_admin'));
select throws_ok(
  $$insert into public.audit_log (action, entity_type) values ('fake.event', 'x')$$,
  '42501', null, 'nobody can insert events directly through the API');
select throws_ok(
  format($$select public.write_audit_event(%L, 'fake.event', 'x', null)$$, (select id from t where name = 'df_admin')),
  '42501', null, 'signed-in users cannot call the server-only audit function');
reset role;

select pg_temp.act_as_anon();
select throws_ok('select * from public.audit_log', '42501', null, 'anon cannot read the audit log');
reset role;

select * from finish();
rollback;
