-- Compliance hub, part 1 (decision 0006, Ben's "State registrations and certs, with expiration
-- tracking"): a manufacturer keeps its registrations, permits, certificates and insurance on file
-- with their expiry dates. Files go to a private bucket through signed URLs and are confirmed by
-- size. Documents are never edited: a renewal is a newer document beside the old one.
-- company_document_status() reports, per document, whether it is in date, expiring within
-- 30 days or expired, so the company and Tenkara see what needs renewing.

create type public.company_document_kind as enum ('registration', 'permit', 'certificate', 'insurance', 'other');

create table public.company_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  kind public.company_document_kind not null,
  title text not null check (length(btrim(title)) between 1 and 200),
  reference text not null default '' check (length(reference) <= 120),
  issuer text not null default '' check (length(issuer) <= 200),
  jurisdiction text not null default '' check (length(jurisdiction) <= 120),
  issued_on date,
  expires_on date,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size bigint not null check (byte_size between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  -- clock_timestamp: a renewal added in the same transaction still sorts after the original.
  created_at timestamptz not null default clock_timestamp(),
  check (expires_on is null or issued_on is null or expires_on >= issued_on)
);
create index company_documents_org on public.company_documents (organization_id, kind);

create function private.company_documents_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.received_at is not null
     or (to_jsonb(new) - 'received_at') is distinct from (to_jsonb(old) - 'received_at') then
    raise exception 'company documents are never changed; add the renewed one' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger company_documents_guard before update or delete on public.company_documents
  for each row execute function private.company_documents_guard();
create trigger audit_company_documents after insert or update on public.company_documents
  for each row execute function private.audit_row_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-documents', 'company-documents', false, 52428800, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

alter table public.company_documents enable row level security;
create policy company_documents_select on public.company_documents for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
revoke all on public.company_documents from anon, authenticated;
grant select on public.company_documents to authenticated;

create function public.register_company_document(p_org uuid, p jsonb, p_file_name text, p_mime_type text,
  p_byte_size bigint, p_sha256 text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_path text := p_org::text || '/' || gen_random_uuid()::text;
begin
  if not private.is_org_manager(p_org) then
    raise exception 'only the company owner or a supervisor keeps company documents' using errcode = 'insufficient_privilege';
  end if;
  insert into public.company_documents (organization_id, kind, title, reference, issuer, jurisdiction, issued_on,
    expires_on, storage_path, file_name, mime_type, byte_size, sha256, uploaded_by)
  values (p_org, (p ->> 'kind')::public.company_document_kind, btrim(p ->> 'title'),
    coalesce(btrim(p ->> 'reference'), ''), coalesce(btrim(p ->> 'issuer'), ''), coalesce(btrim(p ->> 'jurisdiction'), ''),
    nullif(p ->> 'issued_on', '')::date, nullif(p ->> 'expires_on', '')::date,
    v_path, left(btrim(coalesce(p_file_name, 'file')), 200), p_mime_type, p_byte_size, lower(p_sha256), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'path', v_path);
end;
$$;

create function public.confirm_company_document(p_document uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  v_size bigint;
begin
  select * into d from public.company_documents where id = p_document for update;
  if d.id is null or not private.is_org_manager(d.organization_id) then
    raise exception 'document not found' using errcode = 'no_data_found';
  end if;
  if d.received_at is not null then
    return d.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'company-documents' and o.name = d.storage_path;
  if v_size is null or v_size <> d.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.company_documents set received_at = now() where id = d.id;
  return now();
end;
$$;

-- Each document's standing today, with whether a newer document of the same title replaced it.
create function public.company_document_status(p_org uuid)
returns table (document_id uuid, status text, days_left integer, superseded boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id,
         case when d.expires_on is null then 'no_expiry'
              when d.expires_on < current_date then 'expired'
              when d.expires_on <= current_date + 30 then 'expiring'
              else 'valid' end,
         case when d.expires_on is null then null else d.expires_on - current_date end,
         exists (select 1 from public.company_documents n
                  where n.organization_id = d.organization_id and n.received_at is not null
                    and lower(btrim(n.title)) = lower(btrim(d.title)) and n.created_at > d.created_at)
    from public.company_documents d
   where d.organization_id = p_org and d.received_at is not null
     and (private.is_datafield_staff() or private.is_member_of(p_org));
$$;

revoke all on function private.company_documents_guard(),
  public.register_company_document(uuid, jsonb, text, text, bigint, text),
  public.confirm_company_document(uuid), public.company_document_status(uuid) from public, anon, authenticated;
grant execute on function public.register_company_document(uuid, jsonb, text, text, bigint, text),
  public.confirm_company_document(uuid), public.company_document_status(uuid) to authenticated;
