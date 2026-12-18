-- The shared parameter list (Sam's data capture catalog; ADR 0009): read by Tenkara staff and
-- experts only, changed only by migrations, with an app unit suggested only where it is exact.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
select pg_temp.slice_fixture('synthetic', '901', 'MFR-901');

select plan(7);

select results_eq($$ select process, count(*)::int from public.parameter_catalog group by process order by process $$,
  $$ values ('batch', 141), ('continuous', 130) $$, 'Sam''s batch and continuous parameters are loaded');
select results_eq($$ select suggested_unit, suggested_type::text, suggested_stage::text from public.parameter_catalog
                      where process = 'batch' and name = 'Product temperature' $$,
  $$ values ('°C', 'number', 'production') $$, 'a sensor reading gets the app''s unit, a number, during production');
select is((select count(*)::int from public.parameter_catalog where suggested_unit is null and unit_text = 'deg C'), 0,
  'every "deg C" in Sam''s list maps to the app''s °C');

select pg_temp.act_as(pg_temp.id('df_designer'));
select ok((select count(*) from public.parameter_catalog) = 271, 'Tenkara designers read the list');
select throws_like($$ insert into public.parameter_catalog (process, section, name, suggested_key, suggested_type,
                        suggested_stage, suggested_role, sort_order)
                      values ('batch', 'X', 'Y', 'y', 'text', 'production', 'observed', 1) $$,
  '%permission denied%', 'and can''t change it: Sam''s document stays the source');
reset role;
select pg_temp.act_as(pg_temp.id('901.operator'));
select is((select count(*)::int from public.parameter_catalog), 0, 'manufacturers don''t read it');
reset role;
set local role anon;
select throws_like($$ select count(*) from public.parameter_catalog $$, '%permission denied%', 'nor does anyone signed out');
reset role;

select * from finish();
rollback;
