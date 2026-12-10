-- M1.1 identity schema and M1.2 RLS harness: constraints and access per role.
-- Spec: Users, roles and access; Security and privacy. Groundwork for QA-001 and QA-003.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(40);

-- ===================== Setup (as postgres) =====================
create temp table t (name text primary key, id uuid) on commit drop;
grant select on t to authenticated, anon;

insert into t values
  ('df',  pg_temp.create_org('datafield', 'DATAFIELD')),
  ('a',   pg_temp.create_org('manufacturer', 'MFR-001')),
  ('b',   pg_temp.create_org('manufacturer', 'MFR-002'));

insert into t values
  ('df_admin',    pg_temp.create_user('admin@datafield.example.test')),
  ('df_reviewer', pg_temp.create_user('reviewer@datafield.example.test')),
  ('a_owner',     pg_temp.create_user('owner@mfr-001.example.test')),
  ('a_operator',  pg_temp.create_user('operator@mfr-001.example.test')),
  ('a_disabled',  pg_temp.create_user('disabled@mfr-001.example.test')),
  ('a_inactive',  pg_temp.create_user('inactive@mfr-001.example.test')),
  ('b_operator',  pg_temp.create_user('operator@mfr-002.example.test')),
  ('outsider',    pg_temp.create_user('outsider@example.test'));

select pg_temp.add_member((select id from t where name = 'df_admin'),    (select id from t where name = 'df'), '{admin}');
select pg_temp.add_member((select id from t where name = 'df_reviewer'), (select id from t where name = 'df'), '{data_reviewer}');
select pg_temp.add_member((select id from t where name = 'a_owner'),     (select id from t where name = 'a'),  '{company_owner}');
select pg_temp.add_member((select id from t where name = 'a_operator'),  (select id from t where name = 'a'),  '{operator}');
select pg_temp.add_member((select id from t where name = 'a_disabled'),  (select id from t where name = 'a'),  '{operator}');
select pg_temp.add_member((select id from t where name = 'a_inactive'),  (select id from t where name = 'a'),  '{operator}');
select pg_temp.add_member((select id from t where name = 'b_operator'),  (select id from t where name = 'b'),  '{operator}');

update public.memberships set status = 'disabled', disabled_at = now()
  where user_id = (select id from t where name = 'a_disabled');
update public.profiles set is_active = false
  where id = (select id from t where name = 'a_inactive');

-- ===================== Structure =====================
select has_table('public', 'organizations', 'organizations exists');
select has_table('public', 'profiles', 'profiles exists');
select has_table('public', 'memberships', 'memberships exists');
select has_table('public', 'membership_roles', 'membership_roles exists');
select has_table('public', 'invites', 'invites exists');
select enum_has_labels('public', 'app_role',
  array['admin','program_designer','data_reviewer','expert_reviewer','payment_approver','finance',
        'company_owner','supervisor','operator'], 'app_role has the nine spec roles');

-- ===================== Constraints =====================
select ok(exists (select 1 from public.profiles where email = 'operator@mfr-001.example.test'),
  'a profile is created for every auth user');

select throws_ok(
  format($$insert into public.membership_roles (membership_id, role)
           select id, 'operator' from public.memberships where user_id = %L$$,
         (select id from t where name = 'df_reviewer')),
  '23514', null, 'a manufacturer role cannot be granted in the Datafield organisation');

select throws_ok(
  format($$insert into public.membership_roles (membership_id, role)
           select id, 'payment_approver' from public.memberships where user_id = %L$$,
         (select id from t where name = 'a_operator')),
  '23514', null, 'a Datafield role cannot be granted in a manufacturer');

select throws_ok($$insert into public.organizations (kind, code, name)
                  values ('datafield', 'DATAFIELD-2', 'Second')$$,
  '23505', null, 'there is only one Datafield organisation');

select throws_ok($$insert into public.organizations (kind, code, name)
                  values ('manufacturer', 'mfr lower', 'Bad code')$$,
  '23514', null, 'organisation codes are uppercase codes');

select throws_ok(
  format($$insert into public.invites (organization_id, email, roles, token_hash)
           values (%L, 'x@mfr-001.example.test', '{admin}', decode(repeat('ab', 32), 'hex'))$$,
         (select id from t where name = 'a')),
  '23514', null, 'an invite cannot carry a role foreign to the organisation');

select throws_ok(
  format($$insert into public.invites (organization_id, email, roles, token_hash)
           values (%L, 'x@mfr-001.example.test', '{operator}', 'short'::bytea)$$,
         (select id from t where name = 'a')),
  '23514', null, 'invite tokens are stored only as a 32-byte hash');

select lives_ok(
  format($$insert into public.invites (organization_id, email, roles, token_hash)
           values (%L, 'new@mfr-001.example.test', '{operator}', decode(repeat('cd', 32), 'hex'))$$,
         (select id from t where name = 'a')),
  'a valid invite can be stored by the server');

select ok((select expires_at - created_at = interval '7 days' from public.invites
           where email = 'new@mfr-001.example.test'), 'invites expire after 7 days by default');

select throws_ok(
  format($$insert into public.invites (organization_id, email, roles, token_hash)
           values (%L, 'NEW@mfr-001.example.test', '{operator}', decode(repeat('ef', 32), 'hex'))$$,
         (select id from t where name = 'a')),
  '23505', null, 'one open invite per email and organisation (case-insensitive)');

-- ===================== anon =====================
select pg_temp.act_as_anon();
select throws_ok('select * from public.organizations', '42501', null, 'anon cannot read organizations');
select throws_ok('select * from public.profiles', '42501', null, 'anon cannot read profiles');
select throws_ok('select * from public.invites', '42501', null, 'anon cannot read invites');
reset role;

-- ===================== Manufacturer operator (A) =====================
select pg_temp.act_as((select id from t where name = 'a_operator'));
select results_eq('select code from public.organizations order by code',
  array['MFR-001'], 'operator A sees only their own organisation');
select is_empty(format('select 1 from public.organizations where id = %L', (select id from t where name = 'b')),
  'operator A cannot open manufacturer B by id (QA-001 groundwork)');
select is_empty(format('select 1 from public.profiles where id = %L', (select id from t where name = 'b_operator')),
  'operator A cannot see manufacturer B''s people');
select is((select count(*)::int from public.memberships), 4,
  'operator A sees only memberships of their own organisation');
select throws_ok('select * from public.invites', '42501', null,
  'invites (and their token hashes) are never readable through the API');
select throws_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-099', 'X')$$,
  '42501', null, 'operator A cannot create organisations');
select throws_ok(
  format($$insert into public.membership_roles (membership_id, role)
           select id, 'company_owner' from public.memberships where user_id = %L$$,
         (select id from t where name = 'a_operator')),
  '42501', null, 'operator A cannot grant themselves a role');
select lives_ok($$update public.profiles set full_name = 'Demo Operator' where id = auth.uid()$$,
  'operator A can set their own name');
select throws_ok($$update public.profiles set is_active = true where id = auth.uid()$$,
  '42501', null, 'operator A cannot change their own active flag');
update public.profiles set full_name = 'Hijacked' where email = 'owner@mfr-001.example.test';
reset role;
select is((select full_name from public.profiles where email = 'owner@mfr-001.example.test'), '',
  'operator A cannot rename another person');

-- ===================== Manufacturer operator (B) =====================
select pg_temp.act_as((select id from t where name = 'b_operator'));
select results_eq('select code from public.organizations order by code',
  array['MFR-002'], 'operator B sees only their own organisation');
select is_empty(format('select 1 from public.memberships where organization_id = %L', (select id from t where name = 'a')),
  'operator B cannot see manufacturer A''s memberships');
reset role;

-- ===================== Disabled and inactive (QA-003 groundwork) =====================
select pg_temp.act_as((select id from t where name = 'a_disabled'));
select is_empty('select 1 from public.organizations',
  'a disabled membership loses access to its organisation immediately');
select is_empty(format('select 1 from public.profiles where id = %L', (select id from t where name = 'a_owner')),
  'a disabled member can no longer see colleagues');
reset role;

select pg_temp.act_as((select id from t where name = 'a_inactive'));
select is_empty('select 1 from public.organizations',
  'a deactivated account loses access even with an active membership');
update public.profiles set full_name = 'Changed while inactive' where id = auth.uid();
reset role;
select is((select full_name from public.profiles where email = 'inactive@mfr-001.example.test'), '',
  'a deactivated account cannot change even its own profile');

select pg_temp.act_as((select id from t where name = 'outsider'));
select is_empty('select 1 from public.organizations', 'a user with no membership sees no organisation');
reset role;

-- ===================== Datafield staff =====================
select pg_temp.act_as((select id from t where name = 'df_reviewer'));
select is((select count(*)::int from public.organizations), 3,
  'Datafield staff see every organisation');
select throws_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-003', 'X')$$,
  '42501', null, 'a Datafield reviewer (not admin) cannot create organisations');
reset role;

select pg_temp.act_as((select id from t where name = 'df_admin'));
select lives_ok($$insert into public.organizations (kind, code, name) values ('manufacturer', 'MFR-003', 'Synthetic MFR-003')$$,
  'a Datafield admin can create a manufacturer');
select lives_ok(
  format($$insert into public.membership_roles (membership_id, role)
           select id, 'supervisor' from public.memberships where user_id = %L$$,
         (select id from t where name = 'a_operator')),
  'a Datafield admin can grant roles');
reset role;

select * from finish();
rollback;
