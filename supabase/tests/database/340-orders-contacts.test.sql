-- Manufacturer portal step 1 (decision 0006): the company owner declines an order with a reason
-- (and a declined order can't be accepted); Tenkara assigns a program manager whom the
-- manufacturer sees as its point of contact.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');
select pg_temp.slice_fixture('synthetic', '902', 'MFR-902');

select plan(12);

-- ===================== Declining an order =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.decline_agreement(pg_temp.id('901.agreement'), 'Too few runs') $$,
  '%only the company owner%', 'an operator can''t decline an order');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select throws_like($$ select public.decline_agreement(pg_temp.id('901.agreement'), 'Not ours') $$,
  '%only the company owner%', 'another company can''t decline it');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.decline_agreement(pg_temp.id('901.agreement'), ' ') $$,
  '%say why%', 'declining needs a reason');
select lives_ok($$ select public.decline_agreement(pg_temp.id('901.agreement'), 'The rate does not cover the 30-day observation') $$,
  'the company owner declines the order with a reason');
select throws_like($$ select pg_temp.accept(pg_temp.id('901.agreement')) $$,
  '%was declined%', 'a declined order can''t then be accepted');
select is((select count(*)::int from public.agreement_declines), 1, 'the company sees its decline');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select is((select reason from public.agreement_declines where agreement_id = pg_temp.id('901.agreement')),
  'The rate does not cover the 30-day observation', 'Tenkara reads the reason');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select lives_ok($$ select pg_temp.accept(pg_temp.id('902.agreement')) $$, 'another order is accepted as before');
select throws_like($$ select public.decline_agreement(pg_temp.id('902.agreement'), 'Changed my mind') $$,
  '%already accepted%', 'an accepted order can''t be declined');
reset role;

-- ===================== Program manager =====================
select pg_temp.act_as(pg_temp.id('df_designer'));
select throws_like($$ select public.set_program_manager(pg_temp.id('901.assignment'), pg_temp.id('901.owner')) $$,
  '%must be active Tenkara staff%', 'a manufacturer''s own person can''t be the program manager');
select lives_ok($$ select public.set_program_manager(pg_temp.id('901.assignment'), pg_temp.id('df_reviewer')) $$,
  'a designer assigns a Tenkara reviewer as program manager');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select results_eq($$ select program_code, manager_email from public.my_program_managers() $$,
  $$ values ('901', 'df-reviewer@datafield.example.test') $$,
  'the manufacturer sees its program manager''s name and email');
reset role;

select * from finish();
rollback;
