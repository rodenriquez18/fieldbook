-- Equipment register, part 2 (decision 0006, Ben's compliance hub): each machine's manuals and its
-- installation, operational and performance qualification records (IQ, OQ, PQ). Files go to a
-- private bucket through signed URLs and are confirmed by size, as elsewhere. Documents are never
-- edited; a newer one is added beside it. The register shows whether IQ, OQ and PQ are on file.

create type public.equipment_document_kind as enum ('manual', 'iq', 'oq', 'pq', 'other');

create table public.equipment_documents (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  kind public.equipment_document_kind not null,
  title text not null check (length(btrim(title)) between 1 and 200),
  performed_on date,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size bigint not null check (byte_size between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (kind in ('manual', 'other') or performed_on is not null)
);
create index equipment_documents_equipment on public.equipment_documents (equipment_id, kind);
-- Only the arrival time is ever filled in, once.
create function private.equipment_documents_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.received_at is not null
     or (new.id, new.equipment_id, new.kind, new.title, new.performed_on, new.storage_path, new.file_name,
         new.mime_type, new.byte_size, new.sha256, new.uploaded_by, new.created_at)
        is distinct from
        (old.id, old.equipment_id, old.kind, old.title, old.performed_on, old.storage_path, old.file_name,
         old.mime_type, old.byte_size, old.sha256, old.uploaded_by, old.created_at) then
    raise exception 'equipment documents are never changed; add a newer one' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger equipment_documents_guard before update or delete on public.equipment_documents
  for each row execute function private.equipment_documents_guard();
create trigger audit_equipment_documents after insert or update on public.equipment_documents
  for each row execute function private.audit_row_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('equipment-documents', 'equipment-documents', false, 52428800, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

alter table public.equipment_documents enable row level security;
create policy equipment_documents_select on public.equipment_documents for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id
                  and (private.is_datafield_staff() or private.is_member_of(e.organization_id))));
revoke all on public.equipment_documents from anon, authenticated;
grant select on public.equipment_documents to authenticated;

create function public.register_equipment_document(p_equipment uuid, p_kind public.equipment_document_kind,
  p_title text, p_performed_on date, p_file_name text, p_mime_type text, p_byte_size bigint, p_sha256 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_path text := p_equipment::text || '/' || gen_random_uuid()::text;
begin
  if not private.can_edit_equipment(p_equipment) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  if p_performed_on > current_date then
    raise exception 'the qualification date can''t be in the future' using errcode = 'check_violation';
  end if;
  insert into public.equipment_documents (equipment_id, kind, title, performed_on, storage_path, file_name,
    mime_type, byte_size, sha256, uploaded_by)
  values (p_equipment, p_kind, btrim(p_title), p_performed_on, v_path, left(btrim(coalesce(p_file_name, 'file')), 200),
    p_mime_type, p_byte_size, lower(p_sha256), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'path', v_path);
end;
$$;

create function public.confirm_equipment_document(p_document uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.equipment_documents;
  v_size bigint;
begin
  select * into d from public.equipment_documents where id = p_document for update;
  if d.id is null or not private.can_edit_equipment(d.equipment_id) then
    raise exception 'document not found' using errcode = 'no_data_found';
  end if;
  if d.received_at is not null then
    return d.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'equipment-documents' and o.name = d.storage_path;
  if v_size is null or v_size <> d.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.equipment_documents set received_at = now() where id = d.id;
  return now();
end;
$$;

revoke all on function private.equipment_documents_guard(),
  public.register_equipment_document(uuid, public.equipment_document_kind, text, date, text, text, bigint, text),
  public.confirm_equipment_document(uuid) from public, anon, authenticated;
grant execute on function
  public.register_equipment_document(uuid, public.equipment_document_kind, text, date, text, text, bigint, text),
  public.confirm_equipment_document(uuid) to authenticated;
