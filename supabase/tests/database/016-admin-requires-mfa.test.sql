-- M2.2: admin powers require a session verified with MFA (aal2). Spec: invite-only access, rule 4.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(8);

create temp table t (name text primary key, id uuid) on commit drop;
grant select on t to authenticated;
insert into t values ('df', pg_temp.create_org('datafield', 'DATAFIELD')),
                     ('a',  pg_temp.create_org('manufacturer', 'MFR-001'));
insert into t values ('admin', pg_temp.create_user('admin@datafield.example.test')),
                     ('op',    pg_temp.create_user('operator@mfr-001.example.test'));
select pg_temp.add_member((select id from t where name = 'admin'), (select id from t where name = 'df'), '{admin}');
select pg_temp.add_member((select id from t where name = 'op'),    (select id from t where name = 'a'),  '{operator}');

-- Admin signed in by magic link only (aal1): no admin powers.
select pg_temp.act_as((select id from t where name = 'admin'), 'aal1');
select is(private.is_datafield_admin(), false, 'an admin without MFA is not treated as admin');
select throws_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-009', 'X')$$,
  '42501', null, 'an admin without MFA cannot create organisations');
select throws_ok(
  format($$insert into public.membership_roles (membership_id, role)
           select id, 'supervisor' from public.memberships where user_id = %L$$, (select id from t where name = 'op')),
  '42501', null, 'an admin without MFA cannot grant roles');
select is_empty('select 1 from public.audit_log', 'an admin without MFA cannot read the audit log');
select ok((select count(*) from public.organizations) = 2,
  'an admin without MFA still sees what any Datafield staff member sees');
reset role;

-- The same admin after a TOTP challenge (aal2).
select pg_temp.act_as((select id from t where name = 'admin'), 'aal2');
select is(private.is_datafield_admin(), true, 'an admin with MFA is treated as admin');
select lives_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-010', 'Synthetic MFR-010')$$,
  'an admin with MFA can create organisations');
reset role;

-- MFA alone gives nothing: an operator with aal2 is still just an operator.
select pg_temp.act_as((select id from t where name = 'op'), 'aal2');
select throws_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-011', 'X')$$,
  '42501', null, 'an operator with MFA cannot create organisations');
reset role;

select * from finish();
rollback;
