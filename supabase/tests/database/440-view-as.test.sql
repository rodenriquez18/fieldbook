-- Demo-only role viewer: every switch is recorded, append-only, readable by Tenkara admins only,
-- and nobody writes it from the app's own sessions (the web server records it with the service key).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

insert into t values ('df_admin', pg_temp.create_user('df-admin@datafield.example.test'));
select pg_temp.add_member(pg_temp.id('df_admin'), pg_temp.id('df'), '{admin}');

select plan(6);

insert into public.view_as_events (actor_id, target_id, role)
values (pg_temp.id('df_admin'), pg_temp.id('901.operator'), 'operator');

select pg_temp.act_as(pg_temp.id('df_admin'));
select is((select count(*)::int from public.view_as_events), 1, 'a Tenkara admin reads the switches');
reset role;
select pg_temp.act_as(pg_temp.id('df_designer'));
select is((select count(*)::int from public.view_as_events), 0, 'other staff read none');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.view_as_events), 0, 'a manufacturer reads none, even its own');
select throws_like($$ insert into public.view_as_events (actor_id, target_id, role)
                      values (auth.uid(), auth.uid(), 'admin') $$,
  '%permission denied%', 'no session writes a switch itself');
reset role;
select throws_like($$ update public.view_as_events set role = 'admin' $$, '%append-only%', 'switches are never edited');
select throws_like($$ delete from public.view_as_events $$, '%append-only%', 'or deleted');

select * from finish();
rollback;
