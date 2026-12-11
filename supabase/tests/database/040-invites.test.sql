-- M2.1 invites: who may invite whom, single-use email-bound tokens, expiry, resend, cancel,
-- EC-29 (forwarded invite) and EC-30 (person already in another organisation).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();

select plan(26);

create temp table t (name text primary key, id uuid, token text) on commit drop;
grant select, insert, update on t to authenticated;
insert into t (name, id) values
  ('df', pg_temp.create_org('datafield', 'DATAFIELD')),
  ('a',  pg_temp.create_org('manufacturer', 'MFR-001')),
  ('b',  pg_temp.create_org('manufacturer', 'MFR-002'));
insert into t (name, id) values
  ('admin',   pg_temp.create_user('admin@datafield.example.test')),
  ('owner_a', pg_temp.create_user('owner@mfr-001.example.test')),
  ('op_a',    pg_temp.create_user('operator@mfr-001.example.test')),
  ('op_b',    pg_temp.create_user('operator@mfr-002.example.test')),
  ('newbie',  pg_temp.create_user('new@mfr-001.example.test')),
  ('other',   pg_temp.create_user('someone-else@example.test'));
select pg_temp.add_member((select id from t where name = 'admin'),   (select id from t where name = 'df'), '{admin}');
select pg_temp.add_member((select id from t where name = 'owner_a'), (select id from t where name = 'a'),  '{company_owner}');
select pg_temp.add_member((select id from t where name = 'op_a'),    (select id from t where name = 'a'),  '{operator}');
select pg_temp.add_member((select id from t where name = 'op_b'),    (select id from t where name = 'b'),  '{operator}');

-- ===================== Who may invite =====================
select pg_temp.act_as((select id from t where name = 'owner_a'));
insert into t (name, id, token)
  select 'inv1', invite_id, token from public.create_invite(
    (select id from t where name = 'a'), 'New@MFR-001.example.test', '{operator}');
select ok((select token ~ '^[0-9a-f]{64}$' from t where name = 'inv1'),
  'an owner can invite an operator to their company; the token is 32 random bytes');
select throws_ok(
  format($$select * from public.create_invite(%L, 'x@mfr-001.example.test', '{company_owner}')$$, (select id from t where name = 'a')),
  '42501', null, 'an owner cannot invite another owner');
select throws_ok(
  format($$select * from public.create_invite(%L, 'x@mfr-002.example.test', '{operator}')$$, (select id from t where name = 'b')),
  '42501', null, 'an owner cannot invite into another company');
select throws_ok(
  format($$select * from public.create_invite(%L, 'operator@mfr-002.example.test', '{operator}')$$, (select id from t where name = 'a')),
  'P0001', null, 'EC-30: an owner cannot pull in someone who belongs to another organisation');
select throws_ok(
  format($$select * from public.create_invite(%L, 'operator@mfr-001.example.test', '{operator}')$$, (select id from t where name = 'a')),
  '23505', null, 'an existing member cannot be invited again');
select throws_ok(
  format($$select * from public.create_invite(%L, 'new@mfr-001.example.test', '{supervisor}')$$, (select id from t where name = 'a')),
  '23505', null, 'only one open invite per person and organisation');
select throws_ok('select * from public.invites', '42501', null, 'invites (and token hashes) stay unreadable through the API');
select is((select count(*)::int from public.list_invites((select id from t where name = 'a'))), 1,
  'the owner can list their company''s invites');
select ok((select status = 'open' and email = 'new@mfr-001.example.test'
           from public.list_invites((select id from t where name = 'a')) limit 1),
  'listed invites show status and a normalised email, never the token');
reset role;

select pg_temp.act_as((select id from t where name = 'op_a'));
select throws_ok(
  format($$select * from public.create_invite(%L, 'y@mfr-001.example.test', '{operator}')$$, (select id from t where name = 'a')),
  '42501', null, 'an operator cannot invite');
select throws_ok(format('select * from public.list_invites(%L)', (select id from t where name = 'a')),
  '42501', null, 'an operator cannot list invites');
reset role;

select pg_temp.act_as((select id from t where name = 'admin'));
select lives_ok(
  format($$select * from public.create_invite(%L, 'operator@mfr-002.example.test', '{supervisor}')$$, (select id from t where name = 'a')),
  'EC-30: a Datafield admin may decide to add someone from another organisation');
select lives_ok(
  format($$select * from public.create_invite(%L, 'owner2@mfr-002.example.test', '{company_owner}')$$, (select id from t where name = 'b')),
  'a Datafield admin can invite a company owner');
select throws_ok(
  format($$select * from public.create_invite(%L, 'z@mfr-002.example.test', '{admin}')$$, (select id from t where name = 'b')),
  '23514', null, 'roles must still suit the organisation');
reset role;

select pg_temp.act_as((select id from t where name = 'admin'), 'aal1');
select throws_ok(
  format($$select * from public.create_invite(%L, 'q@mfr-002.example.test', '{operator}')$$, (select id from t where name = 'b')),
  '42501', null, 'an admin without MFA cannot invite');
reset role;

-- ===================== Accepting =====================
select pg_temp.act_as((select id from t where name = 'other'));
select throws_ok(format('select public.accept_invite(%L)', (select token from t where name = 'inv1')),
  'P0001', 'invite_wrong_account', 'EC-29: a forwarded invite fails for another account');
reset role;

select pg_temp.act_as((select id from t where name = 'newbie'));
select throws_ok($$select public.accept_invite('deadbeef')$$, 'P0001', 'invite_not_found', 'an unknown token is refused');
select is(public.accept_invite((select token from t where name = 'inv1')), (select id from t where name = 'a'),
  'the invited person accepts and joins the organisation');
select results_eq(
  $$select mr.role::text from public.membership_roles mr join public.memberships m on m.id = mr.membership_id
    where m.user_id = auth.uid()$$,
  array['operator'], 'with exactly the invited roles');
select throws_ok(format('select public.accept_invite(%L)', (select token from t where name = 'inv1')),
  'P0001', 'invite_used', 'an invite works only once');
reset role;
select ok(exists (select 1 from public.audit_log where action = 'invites.updated'
                  and details -> 'new' ->> 'accepted_at' is not null
                  and details::text not like '%token_hash%'),
  'acceptance is audited, without the token hash');

-- ===================== Expiry, resend, cancel =====================
select pg_temp.act_as((select id from t where name = 'owner_a'));
insert into t (name, id, token)
  select 'inv2', invite_id, token from public.create_invite(
    (select id from t where name = 'a'), 'late@mfr-001.example.test', '{operator}');
reset role;
update public.invites set created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
  where id = (select id from t where name = 'inv2');
insert into t (name, id) values ('late', pg_temp.create_user('late@mfr-001.example.test'));
select pg_temp.act_as((select id from t where name = 'late'));
select throws_ok(format('select public.accept_invite(%L)', (select token from t where name = 'inv2')),
  'P0001', 'invite_expired', 'an invite expires after 7 days');
reset role;

select pg_temp.act_as((select id from t where name = 'owner_a'));
insert into t (name, token) values ('inv2_new', public.resend_invite((select id from t where name = 'inv2')));
reset role;
select pg_temp.act_as((select id from t where name = 'late'));
select is(public.accept_invite((select token from t where name = 'inv2_new')), (select id from t where name = 'a'),
  'a re-sent invite works with its new token and a fresh 7 days');
reset role;

select pg_temp.act_as((select id from t where name = 'owner_a'));
insert into t (name, id, token)
  select 'inv3', invite_id, token from public.create_invite(
    (select id from t where name = 'a'), 'cancelled@mfr-001.example.test', '{operator}');
select lives_ok(format('select public.revoke_invite(%L)', (select id from t where name = 'inv3')),
  'the owner can cancel an open invite');
reset role;
insert into t (name, id) values ('cancelled', pg_temp.create_user('cancelled@mfr-001.example.test'));
select pg_temp.act_as((select id from t where name = 'cancelled'));
select throws_ok(format('select public.accept_invite(%L)', (select token from t where name = 'inv3')),
  'P0001', 'invite_revoked', 'a cancelled invite cannot be accepted');
reset role;

select pg_temp.act_as_anon();
select throws_ok($$select public.accept_invite('x')$$, '42501', null, 'anon cannot call invite functions');
reset role;

select * from finish();
rollback;
