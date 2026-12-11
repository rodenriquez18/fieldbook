-- M2.1 Invites (spec: Users, roles and access > invite-only access; EC-29, EC-30).
-- Invites are created, re-sent, cancelled and accepted only through these functions, which check
-- who may do what. The table itself stays closed to the API, so token hashes are never readable.
--
-- * A Datafield admin (with MFA) may invite anyone to any organisation, with roles allowed there.
-- * A company owner may invite supervisors and operators to their own company only.
-- * EC-30: an email that already has a membership in another organisation can only be invited
--   by a Datafield admin ("new membership created only by an admin decision").
-- * Tokens are 32 random bytes (hex), single-use, bound to one email and organisation, expire
--   after 7 days, and are stored only as SHA-256. The plain token is returned once, to the server,
--   which puts it in the invite email.
-- * Accepting requires the signed-in email to match the invite (EC-29: a forwarded link fails).

-- Who may manage invites for an organisation, and which roles they may hand out.
create function private.may_invite(p_org uuid, p_roles public.app_role[]) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select private.is_datafield_admin()
      or (private.has_role(p_org, 'company_owner')
          and p_roles <@ array['supervisor', 'operator']::public.app_role[]);
$$;

create function private.new_invite_token() returns text
language sql volatile
set search_path = ''
as $$ select encode(extensions.gen_random_bytes(32), 'hex'); $$;

create function private.hash_token(p_token text) returns bytea
language sql immutable
set search_path = ''
as $$ select sha256(convert_to(p_token, 'UTF8')); $$;

-- Create an invite; returns its id and the plain token (shown only here).
create function public.create_invite(p_org uuid, p_email text, p_roles public.app_role[])
returns table (invite_id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email extensions.citext := lower(btrim(p_email));
  v_token text := private.new_invite_token();
  v_id uuid;
begin
  if auth.uid() is null or not private.may_invite(p_org, p_roles) then
    raise exception 'not allowed to invite to this organisation with these roles'
      using errcode = 'insufficient_privilege';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid email address' using errcode = 'check_violation';
  end if;
  -- EC-30: someone already in another organisation joins this one only by an admin decision.
  if not private.is_datafield_admin() and exists (
    select 1 from public.profiles p join public.memberships m on m.user_id = p.id
    where p.email = v_email and m.organization_id <> p_org
  ) then
    raise exception 'this person already belongs to another organisation; ask Datafield to add them'
      using errcode = 'P0001', hint = 'EC-30';
  end if;
  if exists (
    select 1 from public.profiles p join public.memberships m on m.user_id = p.id
    where p.email = v_email and m.organization_id = p_org and m.status = 'active'
  ) then
    raise exception 'this person is already a member' using errcode = 'unique_violation';
  end if;

  insert into public.invites (organization_id, email, roles, token_hash, created_by)
  values (p_org, v_email, p_roles, private.hash_token(v_token), auth.uid())
  returning id into v_id;
  return query select v_id, v_token;
end;
$$;

-- Re-send: a fresh token and a fresh 7 days; the old link stops working.
create function public.resend_invite(p_invite uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invites;
  v_token text := private.new_invite_token();
begin
  select * into inv from public.invites where id = p_invite for update;
  if not found or auth.uid() is null or not private.may_invite(inv.organization_id, inv.roles) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if inv.accepted_at is not null or inv.revoked_at is not null then
    raise exception 'invite is no longer open' using errcode = 'P0001';
  end if;
  update public.invites
     set token_hash = private.hash_token(v_token), expires_at = now() + interval '7 days'
   where id = p_invite;
  return v_token;
end;
$$;

create function public.revoke_invite(p_invite uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invites;
begin
  select * into inv from public.invites where id = p_invite for update;
  if not found or auth.uid() is null or not private.may_invite(inv.organization_id, inv.roles) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  if inv.accepted_at is not null then
    raise exception 'invite was already accepted' using errcode = 'P0001';
  end if;
  update public.invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite;
end;
$$;

-- Accept with the token from the email. Errors carry a short reason the app turns into a message:
-- invite_not_found, invite_revoked, invite_used, invite_expired, invite_wrong_account,
-- membership_disabled.
create function public.accept_invite(p_token text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invites;
  v_email extensions.citext;
  v_membership uuid;
  v_status public.membership_status;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = 'insufficient_privilege';
  end if;
  select * into inv from public.invites where token_hash = private.hash_token(p_token) for update;
  if not found then raise exception 'invite_not_found' using errcode = 'P0001'; end if;
  if inv.revoked_at is not null then raise exception 'invite_revoked' using errcode = 'P0001'; end if;
  if inv.accepted_at is not null then raise exception 'invite_used' using errcode = 'P0001'; end if;
  if inv.expires_at <= now() then raise exception 'invite_expired' using errcode = 'P0001'; end if;

  select email into v_email from public.profiles where id = auth.uid() and is_active;
  if v_email is null or v_email <> inv.email then
    raise exception 'invite_wrong_account' using errcode = 'P0001';
  end if;

  select id, status into v_membership, v_status
    from public.memberships where organization_id = inv.organization_id and user_id = auth.uid();
  if v_membership is null then
    insert into public.memberships (organization_id, user_id) values (inv.organization_id, auth.uid())
    returning id into v_membership;
  elsif v_status = 'disabled' then
    -- A disabled person is restored only by an admin, never by an old invite.
    raise exception 'membership_disabled' using errcode = 'P0001';
  end if;

  insert into public.membership_roles (membership_id, role)
  select v_membership, r from unnest(inv.roles) as r
  on conflict do nothing;

  update public.invites set accepted_at = now(), accepted_by = auth.uid() where id = inv.id;
  return inv.organization_id;
end;
$$;

-- Invites of an organisation for its managers, without token hashes.
create function public.list_invites(p_org uuid)
returns table (id uuid, email text, roles public.app_role[], status text, expires_at timestamptz,
               created_at timestamptz)
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (private.is_datafield_admin() or private.has_role(p_org, 'company_owner')) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  return query
    select i.id, i.email::text, i.roles,
           case when i.accepted_at is not null then 'accepted'
                when i.revoked_at is not null then 'cancelled'
                when i.expires_at <= now() then 'expired'
                else 'open' end,
           i.expires_at, i.created_at
      from public.invites i
     where i.organization_id = p_org
     order by i.created_at desc;
end;
$$;

revoke all on function private.may_invite(uuid, public.app_role[]), private.new_invite_token(),
  private.hash_token(text) from public;
revoke all on function public.create_invite(uuid, text, public.app_role[]),
  public.resend_invite(uuid), public.revoke_invite(uuid), public.accept_invite(text),
  public.list_invites(uuid) from public, anon;
grant execute on function public.create_invite(uuid, text, public.app_role[]),
  public.resend_invite(uuid), public.revoke_invite(uuid), public.accept_invite(text),
  public.list_invites(uuid) to authenticated;
