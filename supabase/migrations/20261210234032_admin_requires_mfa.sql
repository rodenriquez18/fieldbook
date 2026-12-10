-- M2.2 MFA (spec: Users, roles and access, rule 4: "internal admins and payment approvers must
-- also use multi-factor authentication"). Defense in depth: besides the app sending admins to
-- /mfa, the database grants admin powers only to sessions verified with a second factor
-- (Supabase sets the JWT claim aal = 'aal2' after a TOTP challenge). A stolen magic link alone
-- (aal1) can't create organisations, grant roles, read the audit log or retry jobs.
-- Payment approvers get the same check when payment tables arrive (M11).

create or replace function private.has_mfa() returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function private.is_datafield_admin() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select private.has_mfa() and exists (
    select 1
    from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where am.kind = 'datafield' and mr.role = 'admin'
  );
$$;

revoke all on function private.has_mfa() from public;
grant execute on function private.has_mfa() to authenticated, service_role;
