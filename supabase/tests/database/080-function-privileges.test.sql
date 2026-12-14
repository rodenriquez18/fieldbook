-- Standing guard (regression for 20261211030000_function_privileges): anonymous visitors can call
-- none of our functions, and worker-only functions are not callable by signed-in users.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

select is_empty(
  $$ select p.oid::regprocedure::text
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and p.proname not in ('rls_auto_enable')
        and p.pronamespace = 'public'::regnamespace
        and has_function_privilege('anon', p.oid, 'execute')
        and p.proowner = (select oid from pg_roles where rolname = 'postgres') $$,
  'anon can execute no security-definer function in the public schema');

select ok(not has_function_privilege('authenticated', 'public.record_evidence_processing(uuid, text, jsonb, jsonb)', 'execute'),
  'signed-in users cannot record evidence processing (worker only)');
select ok(not has_function_privilege('authenticated', 'public.record_release_build(uuid, jsonb, text, text)', 'execute'),
  'signed-in users cannot record a release build (worker only)');
select ok(has_function_privilege('service_role', 'public.record_release_build(uuid, jsonb, text, text)', 'execute'),
  'the worker (service role) still can');

select ok(not has_function_privilege('authenticated', 'public.record_ai_review(uuid, public.ai_review_status, text, text, text, jsonb, text)', 'execute'),
  'signed-in users cannot record an AI review (worker only)');
select ok(not has_function_privilege('authenticated', 'public.record_evidence_phash(uuid, text)', 'execute'),
  'signed-in users cannot record a perceptual hash (worker only)');
select ok(not has_function_privilege('authenticated', 'public.record_instrument_parse(uuid, text, jsonb)', 'execute'),
  'signed-in users cannot record instrument parse results (worker only)');
select ok(not has_function_privilege('authenticated', 'public.instrument_parse_context(uuid)', 'execute'),
  'signed-in users cannot read the instrument parse context (worker only)');
select ok(not has_function_privilege('authenticated', 'public.sweep_calibrations()', 'execute'),
  'signed-in users cannot sweep calibrations (worker only)');
select ok(not has_function_privilege('authenticated', 'public.sweep_evidence_requests()', 'execute'),
  'signed-in users cannot expire evidence requests (worker only)');
select ok(not has_function_privilege('authenticated', 'public.record_notification(uuid, public.notification_status, text, text)', 'execute'),
  'signed-in users cannot record Slack deliveries (worker only)');
select ok(not has_function_privilege('authenticated', 'public.notification_to_post(uuid)', 'execute'),
  'signed-in users cannot read what the worker posts to Slack (worker only)');
select ok(not has_function_privilege('authenticated', 'public.notice_to_email(uuid)', 'execute'),
  'signed-in users cannot read who a notice is emailed to (worker only)');
select ok(not has_function_privilege('authenticated', 'private.ledger_insert(text, uuid, uuid, uuid, uuid, public.ledger_kind, bigint, text, text)', 'execute'),
  'signed-in users cannot write ledger entries directly');
select ok(not has_function_privilege('authenticated', 'public.record_release_build_v2(uuid, jsonb, text, text, jsonb, text, text)', 'execute'),
  'signed-in users cannot record a release build (worker only)');
select ok(not has_function_privilege('authenticated', 'public.record_release_rebuild(uuid, text)', 'execute'),
  'signed-in users cannot record a rebuild result (worker only)');

select * from finish();
rollback;
