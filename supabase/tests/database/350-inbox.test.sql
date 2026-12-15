-- Notifications for manufacturers (decision 0006): Tenkara events land in the company's inbox
-- with codes and a link only; another company never sees them; read state is per person.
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

select plan(9);

-- The slice fixture offered each company an agreement (an order).
select pg_temp.act_as(pg_temp.id('901.owner'));
select results_eq($$ select kind, program_code, link from public.inbox_items $$,
  $$ values ('order_offered', '901', '/agreements/' || pg_temp.id('901.agreement')) $$,
  'a new order reaches the company''s inbox with a code and a link');
select is(public.unread_inbox_count(), 1, 'it is unread');
reset role;

-- A designer adds a task; a run is sent back for correction.
select pg_temp.act_as(pg_temp.id('df_designer'));
select public.add_checklist_item(pg_temp.id('901.assignment'), null, null, 'Send the coating SDS', '', null, false);
reset role;
update public.runs set quality_status = 'needs_correction' where id = pg_temp.id('901.run');

select pg_temp.act_as(pg_temp.id('901.operator'));
select results_eq($$ select kind from public.inbox_items order by created_at $$,
  $$ values ('order_offered'), ('task_added'), ('correction_requested') $$,
  'tasks and correction requests arrive too');
select is((select ref from public.inbox_items where kind = 'correction_requested'), 'R001', 'the run is named by its code');
select is(public.mark_inbox_read(), 3, 'the operator marks everything read');
select is(public.unread_inbox_count(), 0, 'nothing is unread for the operator');
reset role;
select pg_temp.act_as(pg_temp.id('901.owner'));
select is(public.unread_inbox_count(), 3, 'read state is per person: the owner still has three unread');
reset role;

select pg_temp.act_as(pg_temp.id('902.owner'));
select is((select count(*)::int from public.inbox_items), 1, 'another company sees only its own order');
select throws_like($$ insert into public.inbox_items (organization_id, kind, link)
                      values (pg_temp.id('901.org'), 'task_added', '/x') $$,
  '%permission denied%', 'nobody writes to an inbox directly');
reset role;

select * from finish();
rollback;
