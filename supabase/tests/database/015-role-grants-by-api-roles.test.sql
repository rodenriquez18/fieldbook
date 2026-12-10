-- Regression test for 20261210..._role_check_privileges: granting roles must work for the
-- server (service_role) and for Datafield admins. This file's FIRST role grant is made as
-- service_role, in its own session, so a cached plan built as postgres can't hide a denial.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(4);

create temp table t (name text primary key, id uuid) on commit drop;
grant select on t to authenticated, service_role;

-- Setup without touching membership_roles as postgres.
insert into t values ('df', pg_temp.create_org('datafield', 'DATAFIELD')),
                     ('a',  pg_temp.create_org('manufacturer', 'MFR-001'));
insert into t values ('admin', pg_temp.create_user('admin@datafield.example.test')),
                     ('op',    pg_temp.create_user('operator@mfr-001.example.test'));
insert into public.memberships (organization_id, user_id)
  select (select id from t where name = 'df'), (select id from t where name = 'admin');
insert into public.memberships (organization_id, user_id)
  select (select id from t where name = 'a'), (select id from t where name = 'op');

set local role service_role;
select lives_ok(
  $$insert into public.membership_roles (membership_id, role)
    select m.id, 'admin' from public.memberships m
    where m.user_id = (select id from t where name = 'admin')$$,
  'the server (service_role) can grant a role');
select throws_ok(
  $$insert into public.membership_roles (membership_id, role)
    select m.id, 'admin' from public.memberships m
    where m.user_id = (select id from t where name = 'op')$$,
  '23514', null, 'the role-vs-organisation check still applies to the server');
reset role;

select pg_temp.act_as((select id from t where name = 'admin'));
select lives_ok(
  $$insert into public.membership_roles (membership_id, role)
    select m.id, 'operator' from public.memberships m
    where m.user_id = (select id from t where name = 'op')$$,
  'a Datafield admin can grant a role through the API');
select throws_ok(
  $$insert into public.invites (organization_id, email, roles, token_hash)
    values ((select id from t where name = 'a'), 'x@mfr-001.example.test', '{operator}',
            decode(repeat('ab', 32), 'hex'))$$,
  '42501', null, 'the invite check does not open invites to signed-in users (still server-only)');
reset role;

select * from finish();
rollback;
