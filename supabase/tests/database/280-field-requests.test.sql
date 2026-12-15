-- "Request a field" (spec Experiment designer, "Who designs"): a manufacturer assigned to a program
-- proposes a field; a Datafield designer accepts or declines it with a reason. Other companies
-- can't see or make requests for it, and a request is answered once.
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

select plan(15);

-- ===================== Requesting =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ select public.request_field(pg_temp.id('902.program'), pg_temp.id('901.org'), 'Humidity', 'We log it') $$,
  '%isn''t assigned%', 'a company can''t request a field on a program it isn''t assigned to');
select throws_like($$ select public.request_field(pg_temp.id('901.program'), pg_temp.id('902.org'), 'Humidity', 'We log it') $$,
  '%only people of the assigned manufacturer%', 'nobody requests a field on another company''s behalf');
select throws_like($$ select public.request_field(pg_temp.id('901.program'), pg_temp.id('901.org'), ' ', 'We log it') $$,
  '%name the field%', 'the field needs a name');
select lives_ok($$ select public.request_field(pg_temp.id('901.program'), pg_temp.id('901.org'),
                     'Ambient humidity at application', 'Our line logs it every hour and it may explain blistering') $$,
  'an operator of the assigned company requests a field');
select lives_ok($$ select public.request_field(pg_temp.id('901.program'), pg_temp.id('901.org'),
                     'Substrate supplier', 'We change suppliers between batches') $$, 'a second request');
select is((select count(*)::int from public.field_requests), 2, 'the company sees its own requests');
reset role;
select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.field_requests), 0, 'another company sees none of them');
reset role;

-- ===================== Answering =====================
select pg_temp.act_as(pg_temp.id('901.owner'));
select throws_like($$ select public.respond_field_request((select id from public.field_requests where field_name like 'Ambient%'), true, '') $$,
  '%only Datafield designers%', 'a manufacturer can''t answer its own request');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select is((select count(*)::int from public.field_requests where status = 'open'), 2, 'the designer sees the open requests');
select throws_like($$ select public.respond_field_request((select id from public.field_requests where field_name like 'Substrate%'), false, '') $$,
  '%say why%', 'declining needs a reason');
select lives_ok($$ select public.respond_field_request((select id from public.field_requests where field_name like 'Substrate%'), false,
                     'The supplier is already recorded with each batch') $$, 'the designer declines with a reason');
select lives_ok($$ select public.respond_field_request((select id from public.field_requests where field_name like 'Ambient%'), true,
                     'Added in the next version') $$, 'the designer accepts the other');
select throws_like($$ select public.respond_field_request((select id from public.field_requests where field_name like 'Ambient%'), false, 'Changed my mind') $$,
  '%already answered%', 'a request is answered once');
reset role;

-- ===================== Locked and audited =====================
select pg_temp.act_as(pg_temp.id('901.operator'));
select throws_like($$ insert into public.field_requests (program_id, organization_id, requested_by, field_name, reason)
                      values (pg_temp.id('901.program'), pg_temp.id('901.org'), auth.uid(), 'x', 'y') $$,
  '%permission denied%', 'requests are made through the function only');
reset role;
select is((select count(*)::int from public.audit_log
            where entity_type = 'field_requests'
              and entity_id in (select id::text from public.field_requests)), 4,
  'each request and each answer is audited');

select * from finish();
rollback;
