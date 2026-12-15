-- M14 security review (database), schema-wide so a new table can't slip through.
-- Every public table has RLS; anonymous visitors hold no table privileges and can call no
-- security-definer function; no signed-in user can TRUNCATE (which RLS does not cover); every write
-- grant to signed-in users is matched by an RLS policy for that command; security-definer functions
-- pin their search_path; every storage bucket is private.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is(
  (select array_agg(c.relname order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  null, 'every public table has row-level security');

select is(
  (select array_agg(distinct table_name::text order by table_name::text) from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public'),
  null, 'anonymous visitors hold no privileges on any public table');

select is(
  (select array_agg(distinct table_name::text order by table_name::text) from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public'
      and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')),
  null, 'signed-in users cannot truncate, add triggers to or reference any public table');

select is(
  (select array_agg(g.table_name || ':' || g.privilege_type order by g.table_name, g.privilege_type)
     from information_schema.role_table_grants g
    where g.grantee = 'authenticated' and g.table_schema = 'public'
      and g.privilege_type in ('INSERT', 'UPDATE', 'DELETE')
      and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = g.table_name
                         and p.cmd in (g.privilege_type, 'ALL')
                         and p.roles && array['authenticated', 'public']::name[])),
  null, 'every write grant to signed-in users has an RLS policy for that command');

select is(
  (select array_agg(n.nspname || '.' || p.proname order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
      and has_function_privilege('anon', p.oid, 'execute')),
  null, 'anonymous visitors can call no security-definer function');

select is(
  (select array_agg(n.nspname || '.' || p.proname order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  null, 'every security-definer function pins its search_path');

select is((select array_agg(id order by id) from storage.buckets where public), null, 'every storage bucket is private');

select * from finish();
rollback;
