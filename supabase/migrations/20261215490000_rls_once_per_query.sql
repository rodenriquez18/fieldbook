-- Row-level security evaluated once per query, not once per row (cost: database CPU and I/O).
-- Supabase's performance advisor flagged policies that call auth.uid() and the private.* helpers for
-- every row they check: reading 500 measurements asked "is this person Tenkara staff?" 500 times,
-- each a lookup of their memberships. The rules are unchanged; only how often they are worked out:
-- * Checks that don't depend on the row (auth.uid(), is_datafield_staff(), is_designer(),
--   is_datafield_admin(), is_expert()) are wrapped in a scalar subquery, which Postgres evaluates
--   once per statement (an "initplan").
-- * "Member of this company" and "can read this run" compare the row against the person's company
--   ids and run ids, worked out once per statement (my_org_ids(), my_run_ids()):
--     is_member_of(x)               =  x in (my company ids)
--     is_member_of(run_org(r))      =  r in (my run ids)
--     can_read_run(r)               =  staff or r in (my run ids)
--   These are the same definitions as the helpers they replace (private.active_memberships()).
-- The full pgTAP suite (every RLS test per role) runs against the rewritten policies.

-- The person's active companies and the runs of those companies, for one statement.
create function private.my_org_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select am.organization_id from private.active_memberships() am;
$$;

create function private.my_run_ids() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id
    from public.runs r
    join public.assignments a on a.id = r.assignment_id
   where a.organization_id in (select am.organization_id from private.active_memberships() am);
$$;

revoke all on function private.my_org_ids(), private.my_run_ids() from public, anon;
grant execute on function private.my_org_ids(), private.my_run_ids() to authenticated, service_role;

-- Rewrite every policy's expressions. Only these exact call forms are rewritten; anything else is
-- left as it was.
create function pg_temp.once_per_query(e text) returns text
language plpgsql
immutable
as $$
declare
  r text := e;
begin
  if r is null then
    return null;
  end if;
  -- Per-row checks first (they contain calls rewritten below).
  r := regexp_replace(r, 'private\.can_read_run\(([A-Za-z_][A-Za-z0-9_.]*)\)',
         '((SELECT private.is_datafield_staff()) OR (\1 IN (SELECT private.my_run_ids())))', 'g');
  r := regexp_replace(r, 'private\.is_member_of\(private\.run_org\(([A-Za-z_][A-Za-z0-9_.]*)\)\)',
         '(\1 IN (SELECT private.my_run_ids()))', 'g');
  r := regexp_replace(r, 'private\.is_member_of\(([A-Za-z_][A-Za-z0-9_.]*)\)',
         '(\1 IN (SELECT private.my_org_ids()))', 'g');
  -- Row-independent checks: once per statement. (Not when already inside "(SELECT ".)
  r := regexp_replace(r, '(?<!SELECT )private\.(is_datafield_staff|is_designer|is_datafield_admin|is_expert)\(\)',
         '(SELECT private.\1())', 'g');
  r := regexp_replace(r, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
  return r;
end;
$$;

do $$
declare
  p record;
  v_using text;
  v_check text;
  v_sql text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    v_using := pg_temp.once_per_query(p.qual);
    v_check := pg_temp.once_per_query(p.with_check);
    if v_using is distinct from p.qual or v_check is distinct from p.with_check then
      v_sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
      if v_using is not null then
        v_sql := v_sql || format(' using (%s)', v_using);
      end if;
      if v_check is not null then
        v_sql := v_sql || format(' with check (%s)', v_check);
      end if;
      execute v_sql;
    end if;
  end loop;
end $$;

drop function pg_temp.once_per_query(text);

-- Indexes for the columns pages filter or join on that had none (the advisor's other findings are
-- "created by" columns nobody searches; indexing them would only add write cost).
create index if not exists evidence_sample on public.evidence (sample_id);
create index if not exists measurements_sample on public.measurements (sample_id);
create index if not exists measurements_variable on public.measurements (variable_id);
create index if not exists flags_sample on public.flags (sample_id);
create index if not exists flags_observation on public.flags (observation_id);
create index if not exists observations_template on public.observations (template_id);
create index if not exists runs_protocol_version on public.runs (protocol_version_id);
create index if not exists runs_design_condition on public.runs (design_condition_id);
create index if not exists ledger_entries_run on public.ledger_entries (run_id);
create index if not exists ledger_entries_org on public.ledger_entries (organization_id);
create index if not exists ledger_entries_program on public.ledger_entries (program_id);
create index if not exists samples_group on public.samples (sample_group_id);
