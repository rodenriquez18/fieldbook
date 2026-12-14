-- Regression (20261214040000_program_codes): new program codes stay three digits and unique, also
-- after a program holds 999.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
create temp table t (name text primary key, id uuid) on commit drop;
grant select, insert on t to authenticated, anon, service_role;
\ir ../helpers/slice.psql
select pg_temp.staff_fixture();
create function pg_temp.new_code() returns text language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.act_as(pg_temp.id('df_designer'));
  v := public.create_program('Synthetic code test', 'synthetic');
  reset role;
  return (select code from public.programs where id = v);
end $$;

select plan(3);

insert into public.programs (code, name, program_type) values ('001', 'P1', 'synthetic'), ('002', 'P2', 'synthetic');
select is(pg_temp.new_code(), '003', 'the next code follows the highest');
insert into public.programs (code, name, program_type) values ('999', 'P999', 'synthetic');
select is(pg_temp.new_code(), '004', 'after 999 is taken, the lowest unused code is used (regression: was a duplicate "100")');
insert into public.programs (code, name, program_type)
select lpad(n::text, 3, '0'), 'Filler', 'synthetic' from generate_series(5, 998) n;
select throws_like($$ select pg_temp.new_code() $$, '%all 999 program codes are in use%', 'when all of 001-999 are taken it says so (000 stays Program 000''s)');

select * from finish();
rollback;
