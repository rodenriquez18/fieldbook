-- Compliance hub, part 2 (decision 0006, Ben's "Latest SOPs"): Tenkara publishes standard
-- operating procedures to its partners, versioned by code (SOP-001 v1, v2...). Everyone signed in
-- reads them; each person acknowledges the latest version of each SOP once they have read it, and a
-- new version asks again. Files go to a private bucket through signed URLs, as elsewhere; an SOP
-- version is never edited.

create table public.sops (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  version integer not null check (version > 0),
  title text not null check (length(btrim(title)) between 1 and 200),
  summary text not null default '' check (length(summary) <= 2000),
  effective_on date not null,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  byte_size bigint not null check (byte_size between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  unique (code, version)
);
create function private.sops_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.received_at is not null
     or (to_jsonb(new) - 'received_at') is distinct from (to_jsonb(old) - 'received_at') then
    raise exception 'a published SOP is never changed; publish a new version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger sops_guard before update or delete on public.sops
  for each row execute function private.sops_guard();
create trigger audit_sops after insert or update on public.sops
  for each row execute function private.audit_row_change();

create table public.sop_acknowledgements (
  sop_id uuid not null references public.sops (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  acknowledged_at timestamptz not null default now(),
  primary key (sop_id, user_id)
);
create trigger sop_acknowledgements_append_only before update or delete on public.sop_acknowledgements
  for each row execute function private.refuse_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sops', 'sops', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

alter table public.sops enable row level security;
alter table public.sop_acknowledgements enable row level security;
create policy sops_select on public.sops for select to authenticated
  using (received_at is not null or private.is_designer() or private.is_datafield_admin());
-- A person sees their own acknowledgements; Tenkara staff see everyone's; a company's managers see
-- their people's.
create policy sop_acknowledgements_select on public.sop_acknowledgements for select to authenticated
  using (user_id = auth.uid() or private.is_datafield_staff()
         or exists (select 1 from public.memberships m
                     where m.user_id = sop_acknowledgements.user_id and m.status = 'active'
                       and private.is_org_manager(m.organization_id)));
revoke all on public.sops, public.sop_acknowledgements from anon, authenticated;
grant select on public.sops, public.sop_acknowledgements to authenticated;

create function public.register_sop(p_code text, p_title text, p_summary text, p_effective_on date,
  p_file_name text, p_byte_size bigint, p_sha256 text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_version integer;
  v_id uuid;
  v_path text := gen_random_uuid()::text || '.pdf';
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins publish SOPs' using errcode = 'insufficient_privilege';
  end if;
  if p_effective_on is null then
    raise exception 'give the date the SOP takes effect' using errcode = 'check_violation';
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.sops where code = v_code;
  insert into public.sops (code, version, title, summary, effective_on, storage_path, file_name, byte_size, sha256, created_by)
  values (v_code, v_version, btrim(p_title), coalesce(btrim(p_summary), ''), p_effective_on, v_path,
    left(btrim(coalesce(p_file_name, 'sop.pdf')), 200), p_byte_size, lower(p_sha256), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'path', v_path, 'version', v_version);
end;
$$;

create function public.confirm_sop(p_sop uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.sops;
  v_size bigint;
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins publish SOPs' using errcode = 'insufficient_privilege';
  end if;
  select * into s from public.sops where id = p_sop for update;
  if s.id is null then
    raise exception 'SOP not found' using errcode = 'no_data_found';
  end if;
  if s.received_at is not null then
    return s.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'sops' and o.name = s.storage_path;
  if v_size is null or v_size <> s.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.sops set received_at = now() where id = s.id;
  return now();
end;
$$;

-- Only the latest published version of an SOP can be acknowledged.
create function public.acknowledge_sop(p_sop uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.sops;
begin
  select * into s from public.sops where id = p_sop and received_at is not null;
  if s.id is null or auth.uid() is null then
    raise exception 'SOP not found' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.sops n where n.code = s.code and n.version > s.version and n.received_at is not null) then
    raise exception 'a newer version of this SOP is in effect; read that one' using errcode = 'P0001';
  end if;
  insert into public.sop_acknowledgements (sop_id, user_id) values (p_sop, auth.uid()) on conflict do nothing;
  return (select acknowledged_at from public.sop_acknowledgements where sop_id = p_sop and user_id = auth.uid());
end;
$$;

revoke all on function private.sops_guard(), public.register_sop(text, text, text, date, text, bigint, text),
  public.confirm_sop(uuid), public.acknowledge_sop(uuid) from public, anon, authenticated;
grant execute on function public.register_sop(text, text, text, date, text, bigint, text),
  public.confirm_sop(uuid), public.acknowledge_sop(uuid) to authenticated;
