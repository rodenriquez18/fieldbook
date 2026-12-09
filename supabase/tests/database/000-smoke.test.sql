-- M0-A smoke test: proves pgTAP runs against the local stack, and installs the
-- standing guard that every table in the public schema has row-level security.
-- (spec: Security and privacy; engineering.md section 5)
begin;
create extension if not exists pgtap with schema extensions;

select plan(3);

select ok(
  (select count(*) from pg_extension where extname = 'pgtap') = 1,
  'pgTAP is installed'
);

select is_empty(
  $$
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  $$,
  'every table in the public schema has row-level security enabled'
);

select is_empty(
  $$
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and has_table_privilege('anon', c.oid, 'SELECT')
      and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
  $$,
  'no public table is readable by anon without a policy'
);

select * from finish();
rollback;
