-- Guideline files (spec "Guidelines and progress checklist"): each protocol version's guidelines
-- may carry PDF attachments, and the photography protocol shows good and bad example photos.
-- Files belong to a draft version and lock with it when it is published (QA-004); a new version
-- or a template copies the received files (pointing at the same stored object). Whoever may read
-- the version's guidelines may open its files. Uploads go through signed URLs, as elsewhere.

create type public.guideline_file_kind as enum ('attachment', 'good_example', 'bad_example');

create table public.guideline_files (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  kind public.guideline_file_kind not null,
  caption text not null default '' check (length(caption) <= 300),
  storage_path text not null,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size bigint not null check (byte_size between 1 and 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz,
  sort_order integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (kind = 'attachment' or mime_type in ('image/jpeg', 'image/png')),
  check (kind <> 'attachment' or mime_type = 'application/pdf')
);
create index guideline_files_protocol on public.guideline_files (protocol_version_id, kind, sort_order);
create trigger guideline_files_locked before insert or update or delete on public.guideline_files
  for each row execute function private.refuse_locked_protocol_child();
create trigger audit_guideline_files after insert or update or delete on public.guideline_files
  for each row execute function private.audit_row_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guideline-files', 'guideline-files', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

alter table public.guideline_files enable row level security;
create policy guideline_files_select on public.guideline_files for select to authenticated
  using (received_at is not null and (private.can_read_protocol(protocol_version_id) or private.is_expert())
         or private.is_designer());
revoke all on public.guideline_files from anon, authenticated;
grant select on public.guideline_files to authenticated;

-- A designer registers a file on a draft version; the browser then uploads it to the returned path.
create function public.register_guideline_file(p_version uuid, p_kind public.guideline_file_kind, p_caption text,
  p_file_name text, p_mime_type text, p_byte_size bigint, p_sha256 text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_path text := p_version::text || '/' || gen_random_uuid()::text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers add guideline files' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.protocol_versions where id = p_version and status = 'draft') then
    raise exception 'only a draft version can be changed' using errcode = 'P0001', hint = 'QA-004';
  end if;
  if (select count(*) from public.guideline_files where protocol_version_id = p_version) >= 40 then
    raise exception 'a version can have at most 40 guideline files' using errcode = 'P0001';
  end if;
  insert into public.guideline_files (protocol_version_id, kind, caption, storage_path, file_name, mime_type,
    byte_size, sha256, sort_order)
  values (p_version, p_kind, btrim(coalesce(p_caption, '')), v_path, left(btrim(coalesce(p_file_name, 'file')), 200),
    p_mime_type, p_byte_size, lower(p_sha256),
    (select coalesce(max(sort_order), 0) + 1 from public.guideline_files where protocol_version_id = p_version))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'path', v_path);
end;
$$;

-- The file is confirmed once the stored object has arrived with the registered size.
create function public.confirm_guideline_file(p_file uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.guideline_files;
  v_size bigint;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers add guideline files' using errcode = 'insufficient_privilege';
  end if;
  select * into f from public.guideline_files where id = p_file for update;
  if f.id is null then
    raise exception 'guideline file not found' using errcode = 'no_data_found';
  end if;
  if f.received_at is not null then
    return f.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'guideline-files' and o.name = f.storage_path;
  if v_size is null or v_size <> f.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.guideline_files set received_at = now() where id = f.id;
  return now();
end;
$$;

-- Remove a file from a draft version (the locked trigger refuses published versions).
create function public.remove_guideline_file(p_file uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers remove guideline files' using errcode = 'insufficient_privilege';
  end if;
  delete from public.guideline_files where id = p_file;
  if not found then
    raise exception 'guideline file not found' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke all on function public.register_guideline_file(uuid, public.guideline_file_kind, text, text, text, bigint, text),
  public.confirm_guideline_file(uuid), public.remove_guideline_file(uuid) from public, anon, authenticated;
grant execute on function public.register_guideline_file(uuid, public.guideline_file_kind, text, text, text, bigint, text),
  public.confirm_guideline_file(uuid), public.remove_guideline_file(uuid) to authenticated;

-- New versions and templates carry the received files.
create or replace function private.design_snapshot(p_version uuid) returns jsonb
language sql stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'acceptance_criteria', pv.acceptance_criteria, 'safety_stop', pv.safety_stop,
    'photo_protocol', pv.photo_protocol,
    'variables', (select coalesce(jsonb_agg(to_jsonb(v) - 'id' - 'protocol_version_id'), '[]')
                    from public.variables v where v.protocol_version_id = pv.id),
    'conditions', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'protocol_version_id'), '[]')
                     from public.design_conditions c where c.protocol_version_id = pv.id),
    'sample_groups', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                        from public.sample_groups g where g.protocol_version_id = pv.id),
    'observation_templates', (select coalesce(jsonb_agg(to_jsonb(t) - 'id' - 'protocol_version_id'), '[]')
                                from public.observation_templates t where t.protocol_version_id = pv.id),
    'guidelines', (select coalesce(jsonb_agg(to_jsonb(g) - 'id' - 'protocol_version_id'), '[]')
                     from public.guidelines g where g.protocol_version_id = pv.id),
    -- Received files only; the copy points at the same stored object.
    'guideline_files', (select coalesce(jsonb_agg(to_jsonb(f) - 'id' - 'protocol_version_id'), '[]')
                          from public.guideline_files f
                         where f.protocol_version_id = pv.id and f.received_at is not null))
  from public.protocol_versions pv where pv.id = p_version;
$$;

create or replace function private.apply_snapshot(p_version uuid, s jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.protocol_versions
     set acceptance_criteria = coalesce(s ->> 'acceptance_criteria', ''),
         safety_stop = coalesce(s ->> 'safety_stop', ''),
         photo_protocol = coalesce(s ->> 'photo_protocol', '')
   where id = p_version;
  insert into public.variables select (jsonb_populate_record(null::public.variables,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'variables', '[]')) x;
  insert into public.design_conditions select (jsonb_populate_record(null::public.design_conditions,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'conditions', '[]')) x;
  insert into public.sample_groups select (jsonb_populate_record(null::public.sample_groups,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'sample_groups', '[]')) x;
  insert into public.observation_templates select (jsonb_populate_record(null::public.observation_templates,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'observation_templates', '[]')) x;
  insert into public.guidelines select (jsonb_populate_record(null::public.guidelines,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guidelines', '[]')) x;
  insert into public.guideline_files select (jsonb_populate_record(null::public.guideline_files,
    x || jsonb_build_object('id', gen_random_uuid(), 'protocol_version_id', p_version))).*
    from jsonb_array_elements(coalesce(s -> 'guideline_files', '[]')) x;
end;
$$;
