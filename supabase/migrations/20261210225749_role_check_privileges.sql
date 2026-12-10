-- Fix (found by the M2 sign-in e2e tests, Dec 10, 2026): the role-vs-organisation checks on
-- membership_roles and invites called private.role_allowed_in(), which no application role may
-- execute, so granting a role failed with "permission denied" for the server (service_role) and
-- for Datafield admins. The M1 pgTAP test missed it because the plan for the inlined check was
-- first built as postgres and then reused (permissions are checked at planning time).
--
-- The triggers are integrity checks that only read organizations and memberships, so they run
-- with their owner's rights. Callers' own access is still enforced by RLS on the tables.

alter function private.check_membership_role() security definer;
alter function private.check_invite_roles() security definer;
