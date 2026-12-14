-- Finance needs two-step sign-in too (Rod's decision, Dec 14, 2026; the spec required it for admins
-- and payment approvers). Releasing, reversing, uploading proof of transfer and resolving
-- reconciliation items are refused in a session without it, on the server as well as the screen.
create or replace function private.is_finance() returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.is_datafield_role('finance') and private.has_mfa(); $$;
