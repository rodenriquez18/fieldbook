-- Fix: the M3 functions were executable by anon, and two worker-only functions by every
-- signed-in user. Supabase grants EXECUTE on new functions in the public schema directly to anon,
-- authenticated and service_role (default privileges), so `revoke ... from public` alone did not
-- remove it. Found by the Supabase security advisor on the demo project.
--
-- 1. Nothing in the API is for anonymous visitors: revoke EXECUTE on our public functions from anon.
-- 2. record_evidence_processing and record_release_build are for the worker (service role) only.
-- 3. Stop the default grants for functions created later, so each grant is explicit.

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proowner = (select oid from pg_roles where rolname = current_user)
       and p.proname <> 'rls_auto_enable'  -- Supabase's own event-trigger function, not ours
  loop
    execute format('revoke execute on function %s from anon', f);
  end loop;
end
$$;

revoke execute on function public.record_evidence_processing(uuid, text, jsonb, jsonb) from authenticated;
revoke execute on function public.record_release_build(uuid, jsonb, text, text) from authenticated;

alter default privileges in schema public revoke execute on functions from anon, authenticated;
