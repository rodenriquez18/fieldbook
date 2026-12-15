-- M13: Storage and retention (spec: Storage and retention; QA-021, QA-022).
--
-- Supabase Storage stays the source of truth. Every original (evidence and instrument files) gets
-- a browsable copy in the Google Drive Shared Drive "Fieldbook", confirmed by size and SHA-256.
-- Originals leave Supabase only when all five archive checks pass; otherwise nothing is deleted
-- and the refusal is logged and reported. Thumbnails and other derivatives always stay.

-- ---------------------------------------------------------------------------
-- Closing a program (the first archive check)
-- ---------------------------------------------------------------------------
alter table public.programs add column closed_at timestamptz;
alter table public.programs add constraint programs_closed_at check ((status = 'closed') = (closed_at is not null));

create function public.close_program(p_program uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_admin() then
    raise exception 'only a Datafield admin can close a program' using errcode = '42501';
  end if;
  update public.programs set status = 'closed', closed_at = now()
   where id = p_program and status <> 'closed';
  if not found and not exists (select 1 from public.programs where id = p_program) then
    raise exception 'program not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Retention policy: default never archive; the admin sets it per program
-- ---------------------------------------------------------------------------
create table public.retention_policies (
  program_id uuid primary key references public.programs (id) on delete restrict,
  -- Days after the program closed before originals may leave Supabase. Null: never archive.
  archive_after_days integer check (archive_after_days is null or archive_after_days between 1 and 36500),
  updated_by uuid not null references public.profiles (id) on delete restrict,
  updated_at timestamptz not null default now()
);
alter table public.retention_policies enable row level security;
create policy retention_policies_select on public.retention_policies for select to authenticated
  using (private.is_datafield_staff());

create function public.set_retention_policy(p_program uuid, p_archive_after_days integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_admin() then
    raise exception 'only a Datafield admin can set the retention policy' using errcode = '42501';
  end if;
  if not exists (select 1 from public.programs where id = p_program) then
    raise exception 'program not found' using errcode = 'P0002';
  end if;
  insert into public.retention_policies (program_id, archive_after_days, updated_by)
  values (p_program, p_archive_after_days, auth.uid())
  on conflict (program_id) do update
    set archive_after_days = excluded.archive_after_days, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Drive folders, tracked by ID so renaming them in Drive breaks nothing
-- ---------------------------------------------------------------------------
create table public.drive_folders (
  scope text not null check (scope in ('company', 'program', 'run', 'sample')),
  ref_id uuid not null,
  drive_folder_id text not null check (drive_folder_id ~ '^[A-Za-z0-9_-]{1,200}$'),
  created_at timestamptz not null default now(),
  primary key (scope, ref_id)
);
alter table public.drive_folders enable row level security;
create policy drive_folders_select on public.drive_folders for select to authenticated
  using (private.is_datafield_staff());

-- ---------------------------------------------------------------------------
-- One row per original: its Drive copy, restore test and archive state
-- ---------------------------------------------------------------------------
create type public.drive_copy_status as enum ('pending', 'copied', 'failed', 'not_configured');
create type public.restore_status as enum ('untested', 'passed', 'failed');

create table public.file_copies (
  id uuid primary key default gen_random_uuid(),
  file_kind text not null check (file_kind in ('evidence', 'instrument')),
  file_id uuid not null,
  program_id uuid not null references public.programs (id) on delete restrict,
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid references public.samples (id) on delete restrict,
  bucket text not null check (bucket in ('evidence-originals', 'instrument-files')),
  storage_path text not null,
  byte_size bigint not null check (byte_size > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  drive_status public.drive_copy_status not null default 'pending',
  drive_file_id text,
  drive_size bigint,
  drive_sha256 text,
  drive_error text,
  copy_attempts integer not null default 0 check (copy_attempts >= 0),
  copied_at timestamptz,
  restore_status public.restore_status not null default 'untested',
  restore_sha256 text,
  restore_error text,
  restored_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (file_kind, file_id),
  unique (bucket, storage_path),
  -- A copy only counts once Drive's size and checksum match the original (spec check 3).
  check (drive_status <> 'copied'
         or (drive_file_id is not null and drive_size = byte_size and drive_sha256 = sha256 and copied_at is not null)),
  check (restore_status <> 'passed' or (restore_sha256 = sha256 and restored_at is not null)),
  -- Archived originals keep a proven Drive copy and a passed restore test.
  check (archived_at is null or (drive_status = 'copied' and restore_status = 'passed'))
);
create index file_copies_program on public.file_copies (program_id);
create index file_copies_retry on public.file_copies (drive_status) where drive_status <> 'copied';
alter table public.file_copies enable row level security;
create policy file_copies_select on public.file_copies for select to authenticated
  using (private.is_datafield_staff());

-- ---------------------------------------------------------------------------
-- The archive log (spec check 5): append-only
-- ---------------------------------------------------------------------------
create table public.archive_events (
  id uuid primary key default gen_random_uuid(),
  file_copy_id uuid not null references public.file_copies (id) on delete restrict,
  program_id uuid not null references public.programs (id) on delete restrict,
  -- approved: every check passed and the deletion is logged before it happens.
  -- refused: a check failed, nothing was deleted (QA-022).
  outcome text not null check (outcome in ('approved', 'refused', 'deleted', 'delete_failed')),
  reasons text[] not null default '{}',
  detail text not null default '',
  -- Clock time, so several decisions in one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  check ((outcome = 'refused') = (cardinality(reasons) > 0))
);
create index archive_events_copy on public.archive_events (file_copy_id, created_at desc);
create index archive_events_program on public.archive_events (program_id, created_at desc);
create trigger archive_events_append_only before update or delete on public.archive_events
  for each row execute function private.refuse_change();
alter table public.archive_events enable row level security;
create policy archive_events_select on public.archive_events for select to authenticated
  using (private.is_datafield_staff());

-- ---------------------------------------------------------------------------
-- Tracking: each received original is queued for a Drive copy
-- ---------------------------------------------------------------------------
create function private.track_file_copy(p_kind text, p_file uuid, p_run uuid, p_sample uuid, p_bucket text,
  p_path text, p_size bigint, p_sha256 text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.file_copies (file_kind, file_id, program_id, run_id, sample_id, bucket, storage_path, byte_size, sha256)
  select p_kind, p_file, r.program_id, r.id, p_sample, p_bucket, p_path, p_size, p_sha256
    from public.runs r where r.id = p_run
  on conflict (file_kind, file_id) do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.enqueue_job('drive.copy', 'drive.copy:' || v_id::text || ':0', jsonb_build_object('file_copy_id', v_id));
  end if;
end;
$$;

create function private.on_evidence_received() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'received' then
    perform private.track_file_copy('evidence', new.id, new.run_id, new.sample_id, 'evidence-originals',
      new.storage_path, new.byte_size, new.sha256);
  end if;
  return new;
end;
$$;
create trigger evidence_track_copy after insert or update of status on public.evidence
  for each row execute function private.on_evidence_received();

create function private.on_instrument_file_received() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'pending_upload' then
    perform private.track_file_copy('instrument', new.id, new.run_id, null, 'instrument-files',
      new.storage_path, new.byte_size, new.sha256);
  end if;
  return new;
end;
$$;
create trigger instrument_files_track_copy after insert or update of status on public.instrument_files
  for each row execute function private.on_instrument_file_received();

-- Originals received before this migration.
select private.track_file_copy('evidence', e.id, e.run_id, e.sample_id, 'evidence-originals', e.storage_path,
                               e.byte_size, e.sha256)
  from public.evidence e where e.status = 'received';
select private.track_file_copy('instrument', f.id, f.run_id, null, 'instrument-files', f.storage_path,
                               f.byte_size, f.sha256)
  from public.instrument_files f where f.status <> 'pending_upload';

-- ---------------------------------------------------------------------------
-- Worker functions (service role only)
-- ---------------------------------------------------------------------------

-- What the worker needs to copy one original: where it lives and the Drive folder names.
create function public.drive_copy_context(p_copy uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'file_kind', c.file_kind, 'bucket', c.bucket, 'storage_path', c.storage_path,
    'byte_size', c.byte_size, 'sha256', c.sha256, 'drive_status', c.drive_status,
    'drive_file_id', c.drive_file_id, 'archived', c.archived_at is not null,
    -- Evidence may have no sample (a run-level photo): name it after the run instead.
    'file_name', coalesce(i.file_name,
                          coalesce(s.code, 'FB-' || p.code || '-' || r.code) || '-' || left(c.file_id::text, 8)
                           || coalesce('.' || nullif(substring(c.storage_path from '\.([A-Za-z0-9]+)$'), ''), '')),
    'folders', jsonb_build_array(
      jsonb_build_object('scope', 'company', 'ref_id', coalesce(o.id, p.id),
                         'name', coalesce(o.name || ' (' || o.code || ')', 'Unassigned'),
                         'drive_folder_id', (select f.drive_folder_id from public.drive_folders f
                                              where f.scope = 'company' and f.ref_id = coalesce(o.id, p.id))),
      jsonb_build_object('scope', 'program', 'ref_id', p.id, 'name', p.code || ' ' || p.name,
                         'drive_folder_id', (select f.drive_folder_id from public.drive_folders f
                                              where f.scope = 'program' and f.ref_id = p.id)),
      jsonb_build_object('scope', 'run', 'ref_id', r.id, 'name', 'FB-' || p.code || '-' || r.code,
                         'drive_folder_id', (select f.drive_folder_id from public.drive_folders f
                                              where f.scope = 'run' and f.ref_id = r.id))
    ) || case when s.id is null then '[]'::jsonb else jsonb_build_array(
      jsonb_build_object('scope', 'sample', 'ref_id', s.id, 'name', s.code,
                         'drive_folder_id', (select f.drive_folder_id from public.drive_folders f
                                              where f.scope = 'sample' and f.ref_id = s.id))) end)
    from public.file_copies c
    join public.runs r on r.id = c.run_id
    join public.programs p on p.id = c.program_id
    left join public.assignments a on a.id = r.assignment_id
    left join public.organizations o on o.id = a.organization_id
    left join public.samples s on s.id = c.sample_id
    left join public.instrument_files i on c.file_kind = 'instrument' and i.id = c.file_id
   where c.id = p_copy;
$$;

create function public.record_drive_folder(p_scope text, p_ref uuid, p_folder text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v text;
begin
  insert into public.drive_folders (scope, ref_id, drive_folder_id) values (p_scope, p_ref, p_folder)
  on conflict (scope, ref_id) do nothing;
  select drive_folder_id into v from public.drive_folders where scope = p_scope and ref_id = p_ref;
  return v;
end;
$$;

-- Record a copy attempt. Only the Drive copy's state changes: the original is never touched,
-- so a failed copy leaves it exactly as it was (QA-021).
create function public.record_drive_copy(p_copy uuid, p_status public.drive_copy_status, p_drive_file_id text,
  p_size bigint, p_sha256 text, p_error text) returns public.drive_copy_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.file_copies;
  v_status public.drive_copy_status := p_status;
  v_error text := nullif(btrim(coalesce(p_error, '')), '');
begin
  select * into c from public.file_copies where id = p_copy for update;
  if c.id is null then
    raise exception 'file copy not found' using errcode = 'P0002';
  end if;
  if c.drive_status = 'copied' then
    return c.drive_status;
  end if;
  if v_status = 'copied' and (p_drive_file_id is null or p_size is distinct from c.byte_size
                              or p_sha256 is distinct from c.sha256) then
    v_status := 'failed';
    v_error := 'Drive copy does not match the original (size or checksum)';
  end if;
  update public.file_copies
     set drive_status = v_status,
         drive_file_id = coalesce(p_drive_file_id, drive_file_id),
         drive_size = p_size,
         drive_sha256 = p_sha256,
         drive_error = case when v_status = 'copied' then null else left(coalesce(v_error, v_status::text), 500) end,
         copy_attempts = copy_attempts + 1,
         copied_at = case when v_status = 'copied' then now() end
   where id = p_copy;
  return v_status;
end;
$$;

-- Queue another attempt for copies that are not proven yet (failed, never configured, or stuck).
create function public.requeue_drive_copies(p_limit integer default 200) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  n integer := 0;
begin
  for c in
    select id, copy_attempts from public.file_copies fc
     where drive_status <> 'copied' and copy_attempts < 20
       and not exists (select 1 from public.jobs j
                        where j.type = 'drive.copy' and j.status in ('queued', 'running')
                          and j.payload ->> 'file_copy_id' = fc.id::text)
     order by created_at
     limit greatest(1, least(p_limit, 1000))
  loop
    perform public.enqueue_job('drive.copy', 'drive.copy:' || c.id::text || ':' || c.copy_attempts::text,
                               jsonb_build_object('file_copy_id', c.id));
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Record a restore test: the worker fetched the Drive copy back and hashed it (spec check 4).
create function public.record_restore_test(p_copy uuid, p_sha256 text, p_error text) returns public.restore_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.file_copies;
  v public.restore_status;
begin
  select * into c from public.file_copies where id = p_copy for update;
  if c.id is null then
    raise exception 'file copy not found' using errcode = 'P0002';
  end if;
  v := case when nullif(btrim(coalesce(p_error, '')), '') is null and p_sha256 = c.sha256
            then 'passed' else 'failed' end;
  update public.file_copies
     set restore_status = v, restore_sha256 = p_sha256, restored_at = now(),
         restore_error = case when v = 'passed' then null
                              else left(coalesce(nullif(btrim(p_error), ''), 'Restored file does not match the original checksum'), 500) end
   where id = p_copy;
  return v;
end;
$$;

-- Every archive check that fails for one original. Empty means it may leave Supabase.
create function private.archive_blockers(p_copy uuid) returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when c.archived_at is not null then 'already_archived' end,
    -- 1. Program closed and its releases delivered.
    case when p.status <> 'closed' then 'program_not_closed' end,
    case when exists (select 1 from public.dataset_releases d
                       where d.program_id = p.id
                         and (d.status in ('building', 'built')
                              or (d.status = 'released'
                                  and not exists (select 1 from public.release_deliveries x where x.release_id = d.id))))
         then 'releases_not_delivered' end,
    -- 2. Retention period passed (default never).
    case when rp.archive_after_days is null then 'retention_never'
         when p.closed_at is null or p.closed_at + make_interval(days => rp.archive_after_days) > now()
         then 'retention_not_passed' end,
    -- 3. Drive copy exists and matches.
    case when c.drive_status <> 'copied' then 'drive_copy_missing' end,
    -- 4. Restore test fetched it back with the right checksum.
    case when c.restore_status = 'untested' then 'restore_test_missing'
         when c.restore_status = 'failed' then 'restore_test_failed' end
  ], null)
    from public.file_copies c
    join public.programs p on p.id = c.program_id
    left join public.retention_policies rp on rp.program_id = p.id
   where c.id = p_copy;
$$;

-- Report an archive problem: codes only, on the program's channel (Slack never carries evidence).
create function private.report_archive_problem(p_program uuid, p_event text, p_count integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
  select p_event || ':' || p.id::text || ':' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
         case when p.program_type = 'real' then 'review' else 'demo' end::public.notification_channel,
         p.id, p_event, jsonb_build_object('program', p.code, 'flags', p_count),
         '/storage/' || p.id::text
    from public.programs p where p.id = p_program
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.enqueue_job('notify.slack', 'notify.slack:' || v_id::text, jsonb_build_object('notification_id', v_id));
  end if;
end;
$$;

-- Ask to archive one original. Logs the decision first (spec check 5): approved means the worker
-- may now delete it; refused means nothing is deleted and the refusal is reported (QA-022).
create function public.begin_archive(p_copy uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.file_copies;
  v_reasons text[];
begin
  select * into c from public.file_copies where id = p_copy for update;
  if c.id is null then
    raise exception 'file copy not found' using errcode = 'P0002';
  end if;
  v_reasons := private.archive_blockers(p_copy);
  if cardinality(v_reasons) > 0 then
    insert into public.archive_events (file_copy_id, program_id, outcome, reasons, detail)
    values (c.id, c.program_id, 'refused', v_reasons, 'Nothing was deleted');
    -- Only problems worth a person's attention are reported; policy "never" or "not yet" is normal.
    if v_reasons && array['drive_copy_missing', 'restore_test_failed', 'restore_test_missing'] then
      perform private.report_archive_problem(c.program_id, 'archive_refused', 1);
    end if;
    return false;
  end if;
  insert into public.archive_events (file_copy_id, program_id, outcome, detail)
  values (c.id, c.program_id, 'approved', 'All five checks passed; deleting the Supabase original');
  return true;
end;
$$;

-- After an approved deletion attempt.
create function public.record_archive(p_copy uuid, p_deleted boolean, p_detail text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.file_copies;
  v_last text;
begin
  select * into c from public.file_copies where id = p_copy for update;
  if c.id is null then
    raise exception 'file copy not found' using errcode = 'P0002';
  end if;
  select outcome into v_last from public.archive_events where file_copy_id = p_copy
   order by created_at desc, id desc limit 1;
  if v_last is distinct from 'approved' then
    raise exception 'no approved archive decision for this file' using errcode = '55000';
  end if;
  if p_deleted then
    update public.file_copies set archived_at = now() where id = p_copy;
    insert into public.archive_events (file_copy_id, program_id, outcome, detail)
    values (c.id, c.program_id, 'deleted', left(coalesce(p_detail, ''), 500));
  else
    insert into public.archive_events (file_copy_id, program_id, outcome, detail)
    values (c.id, c.program_id, 'delete_failed', left(coalesce(p_detail, ''), 500));
    perform private.report_archive_problem(c.program_id, 'archive_delete_failed', 1);
  end if;
end;
$$;

-- Queue archive attempts for originals in closed programs whose retention policy allows it.
-- The checks themselves run in begin_archive; this only picks plausible candidates.
create function public.enqueue_archive_jobs(p_limit integer default 200) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  n integer := 0;
begin
  for c in
    select fc.id from public.file_copies fc
      join public.programs p on p.id = fc.program_id
      join public.retention_policies rp on rp.program_id = p.id
     where fc.archived_at is null and p.status = 'closed' and rp.archive_after_days is not null
       and p.closed_at + make_interval(days => rp.archive_after_days) <= now()
     order by fc.created_at
     limit greatest(1, least(p_limit, 1000))
  loop
    if public.enqueue_job('storage.archive', 'storage.archive:' || c.id::text || ':'
                          || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'),
                          jsonb_build_object('file_copy_id', c.id)) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Staff overview for one program's storage page.
create function public.program_storage_summary(p_program uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'files', count(*),
      'bytes', coalesce(sum(byte_size), 0),
      'copied', count(*) filter (where drive_status = 'copied'),
      'pending', count(*) filter (where drive_status = 'pending'),
      'failed', count(*) filter (where drive_status = 'failed'),
      'not_configured', count(*) filter (where drive_status = 'not_configured'),
      'restore_passed', count(*) filter (where restore_status = 'passed'),
      'restore_failed', count(*) filter (where restore_status = 'failed'),
      'archived', count(*) filter (where archived_at is not null))
      from public.file_copies where program_id = p_program);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.close_program(uuid), public.set_retention_policy(uuid, integer),
  public.drive_copy_context(uuid), public.record_drive_folder(text, uuid, text),
  public.record_drive_copy(uuid, public.drive_copy_status, text, bigint, text, text),
  public.requeue_drive_copies(integer), public.record_restore_test(uuid, text, text),
  public.begin_archive(uuid), public.record_archive(uuid, boolean, text),
  public.enqueue_archive_jobs(integer), public.program_storage_summary(uuid),
  private.track_file_copy(text, uuid, uuid, uuid, text, text, bigint, text),
  private.archive_blockers(uuid), private.report_archive_problem(uuid, text, integer),
  private.on_evidence_received(), private.on_instrument_file_received()
  from public, anon, authenticated;

grant execute on function public.close_program(uuid), public.set_retention_policy(uuid, integer),
  public.program_storage_summary(uuid) to authenticated;
grant execute on function public.drive_copy_context(uuid), public.record_drive_folder(text, uuid, text),
  public.record_drive_copy(uuid, public.drive_copy_status, text, bigint, text, text),
  public.requeue_drive_copies(integer), public.record_restore_test(uuid, text, text),
  public.begin_archive(uuid), public.record_archive(uuid, boolean, text),
  public.enqueue_archive_jobs(integer) to service_role;
