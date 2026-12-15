-- Buyer download links (spec Dataset Studio, "Delivery"): "a time-limited, logged download link
-- ... Buyers never log in to Fieldbook."
--
-- An admin creates a link for one released dataset and one named recipient. Fieldbook stores only
-- the SHA-256 of the link's secret token, shows the full link once, and lets it expire (1 to 30
-- days) or be revoked. Every download is logged against the link. A recalled or withdrawn release
-- stops every link at once. The public download route uses the service role; nothing here is
-- callable by anonymous users.

create table public.release_download_links (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  recipient text not null check (length(btrim(recipient)) between 1 and 200),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete restrict,
  check ((revoked_at is null) = (revoked_by is null)),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index release_download_links_release on public.release_download_links (release_id);

-- Only revocation may change a link, once.
create function private.release_download_links_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.revoked_at is not null
     or (new.id, new.release_id, new.recipient, new.token_sha256, new.expires_at, new.created_by, new.created_at)
        is distinct from
        (old.id, old.release_id, old.recipient, old.token_sha256, old.expires_at, old.created_by, old.created_at) then
    raise exception 'a download link is only ever revoked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger release_download_links_guard before update or delete on public.release_download_links
  for each row execute function private.release_download_links_guard();
create trigger audit_release_download_links after insert or update on public.release_download_links
  for each row execute function private.audit_row_change();

create table public.release_downloads (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.release_download_links (id) on delete restrict,
  file text not null check (length(file) between 1 and 500),
  downloaded_at timestamptz not null default clock_timestamp()
);
create index release_downloads_link on public.release_downloads (link_id, downloaded_at);
create trigger release_downloads_append_only before update or delete on public.release_downloads
  for each row execute function private.refuse_change();

alter table public.release_download_links enable row level security;
alter table public.release_downloads enable row level security;
create policy release_download_links_select on public.release_download_links for select to authenticated
  using (private.is_datafield_staff());
create policy release_downloads_select on public.release_downloads for select to authenticated
  using (private.is_datafield_staff());
revoke all on public.release_download_links, public.release_downloads from anon, authenticated;
grant select on public.release_download_links, public.release_downloads to authenticated;

-- An admin creates a link; the web server generated the token and sends only its hash.
create function public.create_release_download_link(p_release uuid, p_recipient text, p_days integer,
  p_token_sha256 text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.dataset_releases;
  v_id uuid;
begin
  if not private.is_datafield_admin() then
    raise exception 'only a Datafield admin creates download links' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.dataset_releases where id = p_release;
  if d.id is null then
    raise exception 'release not found' using errcode = 'no_data_found';
  end if;
  if d.status not in ('released', 'superseded') then
    raise exception 'only a released dataset can be delivered' using errcode = 'P0001';
  end if;
  if (select program_type from public.programs where id = d.program_id) <> 'real' then
    raise exception 'synthetic and test data are never delivered to buyers' using errcode = 'P0001';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'a link lasts 1 to 30 days' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_recipient, ''))) = 0 then
    raise exception 'name the recipient' using errcode = 'check_violation';
  end if;
  insert into public.release_download_links (release_id, recipient, token_sha256, expires_at, created_by)
  values (p_release, btrim(p_recipient), lower(p_token_sha256), now() + make_interval(days => p_days), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.revoke_release_download_link(p_link uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_admin() then
    raise exception 'only a Datafield admin revokes download links' using errcode = 'insufficient_privilege';
  end if;
  update public.release_download_links set revoked_at = now(), revoked_by = auth.uid()
   where id = p_link and revoked_at is null;
  if not found then
    raise exception 'link not found or already revoked' using errcode = 'P0001';
  end if;
end;
$$;

-- For the public download route (service role only): the link's release if the token is valid,
-- not expired, not revoked, and the release is still deliverable.
create function public.resolve_release_download(p_token_sha256 text)
returns table (link_id uuid, release_id uuid, storage_prefix text, manifest jsonb, version text,
               program_code text, recipient text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, d.id, d.storage_prefix, d.manifest, d.version, p.code, l.recipient, l.expires_at
    from public.release_download_links l
    join public.dataset_releases d on d.id = l.release_id
    join public.programs p on p.id = d.program_id
   where l.token_sha256 = lower(p_token_sha256)
     and l.revoked_at is null
     and l.expires_at > now()
     and d.status in ('released', 'superseded')
     and p.program_type = 'real';
$$;

create function public.record_release_download(p_link uuid, p_file text) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.release_downloads (link_id, file) values (p_link, left(p_file, 500));
$$;

revoke all on function private.release_download_links_guard(),
  public.create_release_download_link(uuid, text, integer, text),
  public.revoke_release_download_link(uuid),
  public.resolve_release_download(text),
  public.record_release_download(uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_release_download_link(uuid, text, integer, text),
  public.revoke_release_download_link(uuid) to authenticated;
grant execute on function public.resolve_release_download(text), public.record_release_download(uuid, text)
  to service_role;
