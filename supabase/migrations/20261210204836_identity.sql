-- M1.1 Identity: organizations, profiles, memberships, membership_roles, invites.
-- Spec: "Users, roles and access"; "Data model" > Identity; "Security and privacy".
--
-- A person has many memberships (one per organisation) and each membership has many roles
-- (REQ-05). Every access check goes through private.* helpers that require the account AND the
-- membership to be active, so disabling either cuts access off on the next request (QA-003).
-- RLS is enabled on every table in this migration; anon has no privileges on any of them.

create extension if not exists citext with schema extensions;

-- Helpers live in a schema the API does not expose.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.app_role as enum (
  -- Datafield
  'admin', 'program_designer', 'data_reviewer', 'expert_reviewer', 'payment_approver', 'finance',
  -- Manufacturer
  'company_owner', 'supervisor', 'operator'
);

create type public.organization_kind as enum ('datafield', 'manufacturer', 'expert_partner');

create type public.membership_status as enum ('active', 'disabled');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  kind public.organization_kind not null,
  name text not null check (length(btrim(name)) > 0),
  -- Stable code used in datasets and Slack instead of names, e.g. MFR-001 (spec: anonymisation).
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'),
  -- Due dates are computed in the organisation's zone and stored in UTC (EC-22).
  time_zone text not null default 'UTC' check (length(time_zone) > 0),
  created_at timestamptz not null default now()
);
-- Exactly one Datafield organisation.
create unique index organizations_single_datafield on public.organizations (kind)
  where kind = 'datafield';

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext not null unique,
  full_name text not null default '' ,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  status public.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  unique (organization_id, user_id),
  check ((status = 'disabled') = (disabled_at is not null))
);
create index memberships_user_id on public.memberships (user_id);

create table public.membership_roles (
  membership_id uuid not null references public.memberships (id) on delete cascade,
  role public.app_role not null,
  granted_at timestamptz not null default now(),
  primary key (membership_id, role)
);

-- Invites (spec: invite-only access). Created only by the server (M2); single-use, bound to one
-- email and one organisation, 7-day expiry, token stored only as a SHA-256 hash.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email extensions.citext not null,
  roles public.app_role[] not null check (cardinality(roles) > 0),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  check (expires_at > created_at),
  check ((accepted_at is null) = (accepted_by is null)),
  check (accepted_at is null or revoked_at is null)
);
-- At most one open invite per email and organisation.
create unique index invites_one_open_per_email on public.invites (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

-- A role must belong to the organisation's kind (mirrors ROLES_BY_ORGANIZATION_KIND in
-- packages/domain/src/roles.ts).
create function private.role_allowed_in(kind public.organization_kind, role public.app_role)
returns boolean
language sql immutable
set search_path = ''
as $$
  select case kind
    when 'datafield' then role in ('admin', 'program_designer', 'data_reviewer',
                                   'expert_reviewer', 'payment_approver', 'finance')
    when 'manufacturer' then role in ('company_owner', 'supervisor', 'operator')
    when 'expert_partner' then role = 'expert_reviewer'
  end;
$$;

create function private.check_membership_role() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  org_kind public.organization_kind;
begin
  select o.kind into org_kind
  from public.memberships m join public.organizations o on o.id = m.organization_id
  where m.id = new.membership_id;
  if not private.role_allowed_in(org_kind, new.role) then
    raise exception 'role % is not allowed in a % organisation', new.role, org_kind
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger membership_roles_allowed
  before insert or update on public.membership_roles
  for each row execute function private.check_membership_role();

create function private.check_invite_roles() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  org_kind public.organization_kind;
  r public.app_role;
begin
  select kind into org_kind from public.organizations where id = new.organization_id;
  foreach r in array new.roles loop
    if not private.role_allowed_in(org_kind, r) then
      raise exception 'role % is not allowed in a % organisation', r, org_kind
        using errcode = 'check_violation';
    end if;
  end loop;
  return new;
end;
$$;

create trigger invites_roles_allowed
  before insert or update on public.invites
  for each row execute function private.check_invite_roles();

-- Every auth user gets a profile (email copied from auth).
create function private.handle_new_user() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies can call them without recursion)
-- ---------------------------------------------------------------------------

-- Active memberships of the current user: account active AND membership active.
create function private.active_memberships()
returns table (membership_id uuid, organization_id uuid, kind public.organization_kind)
language sql stable
security definer
set search_path = ''
as $$
  select m.id, m.organization_id, o.kind
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  join public.organizations o on o.id = m.organization_id
  where m.user_id = auth.uid()
    and m.status = 'active'
    and p.is_active;
$$;

create function private.is_member_of(org uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.active_memberships() am where am.organization_id = org);
$$;

create function private.has_role(org uuid, wanted public.app_role) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where am.organization_id = org and mr.role = wanted
  );
$$;

-- Any active member of the Datafield organisation (staff see across manufacturers).
create function private.is_datafield_staff() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.active_memberships() am where am.kind = 'datafield');
$$;

create function private.is_datafield_admin() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where am.kind = 'datafield' and mr.role = 'admin'
  );
$$;

revoke all on all functions in schema private from public;
grant execute on function
  private.active_memberships(),
  private.is_member_of(uuid),
  private.has_role(uuid, public.app_role),
  private.is_datafield_staff(),
  private.is_datafield_admin()
to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.membership_roles enable row level security;
alter table public.invites enable row level security;

-- Nothing for anon. Authenticated users get only what the policies below allow.
revoke all on public.organizations, public.profiles, public.memberships,
  public.membership_roles, public.invites from anon, authenticated;

grant select, insert, update on public.organizations to authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant select, insert, update on public.memberships to authenticated;
grant select, insert, delete on public.membership_roles to authenticated;
-- invites: no privileges at all for authenticated. Only the server (service role) touches them,
-- so token hashes are never readable from the API.

-- organizations: members see their own; Datafield staff see all; only Datafield admins write.
create policy organizations_select on public.organizations for select to authenticated
  using (private.is_member_of(id) or private.is_datafield_staff());
create policy organizations_insert on public.organizations for insert to authenticated
  with check (private.is_datafield_admin());
create policy organizations_update on public.organizations for update to authenticated
  using (private.is_datafield_admin()) with check (private.is_datafield_admin());

-- profiles: yourself, people in your organisations, and everyone for Datafield staff.
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or private.is_datafield_staff()
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.id and private.is_member_of(m.organization_id)
    )
  );
-- Only your own name, and only while your account is active.
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() and is_active) with check (id = auth.uid());

-- memberships: those of your organisations (and your own); Datafield staff see all.
create policy memberships_select on public.memberships for select to authenticated
  using (
    user_id = auth.uid()
    or private.is_member_of(organization_id)
    or private.is_datafield_staff()
  );
create policy memberships_insert on public.memberships for insert to authenticated
  with check (private.is_datafield_admin());
create policy memberships_update on public.memberships for update to authenticated
  using (private.is_datafield_admin()) with check (private.is_datafield_admin());

-- membership_roles: visible with the membership; only Datafield admins grant or remove.
create policy membership_roles_select on public.membership_roles for select to authenticated
  using (
    exists (
      select 1 from public.memberships m
      where m.id = membership_roles.membership_id
        and (m.user_id = auth.uid() or private.is_member_of(m.organization_id)
             or private.is_datafield_staff())
    )
  );
create policy membership_roles_insert on public.membership_roles for insert to authenticated
  with check (private.is_datafield_admin());
create policy membership_roles_delete on public.membership_roles for delete to authenticated
  using (private.is_datafield_admin());
