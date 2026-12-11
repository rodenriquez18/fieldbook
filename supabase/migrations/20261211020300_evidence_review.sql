-- M3.4 Evidence and review (minimal, on the real schema).
-- Spec: "Evidence capture"; "Storage and retention"; "Review, verification and anti-fraud";
-- "Statuses". QA-015 (one decision per revision), QA-005 (failed but verified).
--
-- Evidence: files go straight from the device to a private bucket through a signed upload URL the
-- server issues after register_evidence() has checked access. The original is never modified; the
-- worker verifies its SHA-256 and makes the derivatives. Storage objects have no API policies:
-- only the server (service role) issues signed URLs, after an access check.

-- ---------------------------------------------------------------------------
-- Buckets (private; no policies for anon or authenticated)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('evidence-originals', 'evidence-originals', false, 52428800,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
         'video/mp4', 'video/webm', 'video/quicktime']),
  ('evidence-derivatives', 'evidence-derivatives', false, 20971520,
   array['image/jpeg', 'image/webp']),
  ('releases', 'releases', false, 209715200, null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Evidence
-- ---------------------------------------------------------------------------
create type public.evidence_kind as enum ('photo', 'video');
create type public.capture_method as enum ('in_app', 'file_picker');
create type public.evidence_status as enum ('pending_upload', 'received');

create table public.evidence (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid references public.samples (id) on delete restrict,
  observation_id uuid references public.observations (id) on delete restrict,
  kind public.evidence_kind not null,
  -- Random, never guessable: {run id}/{random uuid}.{ext}
  storage_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  -- Declared by the device; the worker recomputes it from the stored original.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  sha256_verified_at timestamptz,
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  capture_method public.capture_method not null,
  -- Quality measured on the device after capture; server_quality is measured again by the worker.
  quality jsonb not null default '{}' check (jsonb_typeof(quality) = 'object'),
  server_quality jsonb,
  quality_override_reason text,
  client_captured_at timestamptz,
  capture_session_id uuid,
  device text not null default '',
  request_id uuid not null unique,
  uploaded_by uuid references public.profiles (id) on delete set null,
  status public.evidence_status not null default 'pending_upload',
  -- Server receipt time: set by the database, never by the device.
  received_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'received') = (received_at is not null))
);
create index evidence_run on public.evidence (run_id);
create index evidence_observation on public.evidence (observation_id);
-- Exact duplicates across records are a fraud signal (spec: Review stage 1).
create index evidence_sha256 on public.evidence (sha256);

create table public.evidence_derivatives (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references public.evidence (id) on delete restrict,
  kind text not null check (kind in ('thumbnail', 'display', 'scrubbed')),
  storage_path text not null unique,
  width integer not null,
  height integer not null,
  byte_size bigint not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (evidence_id, kind)
);

-- Starting quality rules (spec: Quality check; calibrated before the pilot).
create function private.photo_quality_problems(q jsonb) returns text[]
language sql immutable
set search_path = ''
as $$
  select array_remove(array[
    case when (q ->> 'brightness')::numeric not between 70 and 190 then 'exposure' end,
    case when (q ->> 'dark_share')::numeric >= 0.05 then 'crushed_shadows' end,
    case when (q ->> 'bright_share')::numeric >= 0.05 then 'blown_highlights' end,
    case when (q ->> 'long_edge')::numeric < 1600 then 'too_small' end,
    case when (q ->> 'sharpness')::numeric < coalesce((q ->> 'sharpness_threshold')::numeric, 0) then 'blurry' end
  ], null);
$$;

-- Register a capture before upload; returns where to upload it. Retries return the same row.
create function public.register_evidence(
  p_request_id uuid, p_run uuid, p_sample uuid, p_observation uuid,
  p_kind public.evidence_kind, p_mime_type text, p_byte_size bigint, p_sha256 text,
  p_width integer, p_height integer, p_capture_method public.capture_method,
  p_quality jsonb, p_override_reason text, p_client_captured_at timestamptz,
  p_capture_session uuid, p_device text)
returns table (evidence_id uuid, storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.evidence;
  v_ext text;
  v_path text;
  v_id uuid;
  v_problems text[];
begin
  select * into v_existing from public.evidence where request_id = p_request_id;
  if found then
    if v_existing.uploaded_by is distinct from auth.uid() then
      raise exception 'request id already used' using errcode = 'unique_violation';
    end if;
    return query select v_existing.id, v_existing.storage_path;
    return;
  end if;
  if p_run is null or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if p_sample is not null and not exists (select 1 from public.samples where id = p_sample and run_id = p_run) then
    raise exception 'sample belongs to another run' using errcode = 'check_violation';
  end if;
  if p_observation is not null and not exists (
    select 1 from public.observations where id = p_observation and run_id = p_run
      and (p_sample is null or sample_id = p_sample)) then
    raise exception 'observation belongs to another run or sample' using errcode = 'check_violation';
  end if;
  v_ext := case p_mime_type
    when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp'
    when 'image/heic' then 'heic' when 'image/heif' then 'heif' when 'video/mp4' then 'mp4'
    when 'video/webm' then 'webm' when 'video/quicktime' then 'mov' end;
  if v_ext is null then
    raise exception 'unsupported file type' using errcode = 'check_violation';
  end if;
  v_problems := case when p_kind = 'photo' then private.photo_quality_problems(coalesce(p_quality, '{}')) else '{}' end;
  if cardinality(v_problems) > 0 and length(btrim(coalesce(p_override_reason, ''))) = 0 then
    raise exception 'photo failed the quality check (%); retake it or give a reason',
      array_to_string(v_problems, ', ') using errcode = 'check_violation';
  end if;

  v_id := gen_random_uuid();
  v_path := p_run::text || '/' || gen_random_uuid()::text || '.' || v_ext;
  insert into public.evidence (id, run_id, sample_id, observation_id, kind, storage_path, mime_type,
    byte_size, sha256, width, height, capture_method, quality, quality_override_reason,
    client_captured_at, capture_session_id, device, request_id, uploaded_by)
  values (v_id, p_run, p_sample, p_observation, p_kind, v_path, p_mime_type, p_byte_size,
    lower(p_sha256), p_width, p_height, p_capture_method, coalesce(p_quality, '{}'),
    nullif(btrim(coalesce(p_override_reason, '')), ''), p_client_captured_at, p_capture_session,
    left(coalesce(p_device, ''), 200), p_request_id, auth.uid());

  if cardinality(v_problems) > 0 then
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, 'photo_quality_override',
            array_to_string(v_problems, ', ') || ': ' || btrim(p_override_reason), 2);
  end if;
  if p_capture_method = 'file_picker' then
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, 'gallery_upload', 'Captured outside the in-app camera', 2);
  end if;
  if exists (select 1 from public.evidence e where e.sha256 = lower(p_sha256) and e.id <> v_id) then
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, 'duplicate_evidence', 'Same file already submitted elsewhere', 5);
  end if;
  return query select v_id, v_path;
end;
$$;

-- After the device uploaded: confirm the stored object matches, mark it received and queue
-- verification and derivatives. Only then does the device show "Received by Datafield".
create function public.confirm_evidence(p_evidence uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.evidence;
  v_size bigint;
begin
  select * into e from public.evidence where id = p_evidence for update;
  if not found or not private.can_record_on_run(e.run_id) then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  if e.status = 'received' then
    return e.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'evidence-originals' and o.name = e.storage_path;
  if v_size is null then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  if v_size <> e.byte_size then
    raise exception 'the stored file size does not match the capture' using errcode = 'P0001';
  end if;
  update public.evidence set status = 'received', received_at = now() where id = p_evidence;
  perform public.enqueue_job('evidence.process', 'evidence.process:' || p_evidence::text,
                             jsonb_build_object('evidence_id', p_evidence));
  update public.runs set revision = revision + 1 where id = e.run_id;
  return now();
end;
$$;

-- Worker only: record the checksum verification, server quality and derivatives.
create function public.record_evidence_processing(p_evidence uuid, p_sha256 text,
  p_server_quality jsonb, p_derivatives jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.evidence;
  d jsonb;
begin
  select * into e from public.evidence where id = p_evidence for update;
  if not found then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  if lower(p_sha256) <> e.sha256 then
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (e.run_id, e.sample_id, e.observation_id, 'checksum_mismatch',
            'Stored file differs from what the device captured', 8);
  elsif e.sha256_verified_at is null then
    update public.evidence set sha256_verified_at = now() where id = p_evidence;
  end if;
  update public.evidence set server_quality = p_server_quality where id = p_evidence;
  for d in select * from jsonb_array_elements(coalesce(p_derivatives, '[]')) loop
    insert into public.evidence_derivatives (evidence_id, kind, storage_path, width, height, byte_size, sha256)
    values (p_evidence, d ->> 'kind', d ->> 'storage_path', (d ->> 'width')::int, (d ->> 'height')::int,
            (d ->> 'byte_size')::bigint, d ->> 'sha256')
    on conflict (evidence_id, kind) do nothing;
  end loop;
end;
$$;

-- A scheduled observation that requires a photo can't be submitted without a received one.
create function private.check_observation_photo() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' and new.kind = 'scheduled'
     and exists (select 1 from public.observation_templates t where t.id = new.template_id and t.photo_required)
     and not exists (select 1 from public.evidence e where e.observation_id = new.id
                       and e.kind = 'photo' and e.status = 'received') then
    raise exception 'take the required photo before submitting' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger observations_photo before update on public.observations
  for each row execute function private.check_observation_photo();

create trigger evidence_no_delete before delete on public.evidence
  for each row execute function private.refuse_change();
create trigger evidence_derivatives_no_delete before delete on public.evidence_derivatives
  for each row execute function private.refuse_change();
-- The original's identity never changes.
create function private.refuse_evidence_identity_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path is distinct from old.storage_path or new.sha256 is distinct from old.sha256
     or new.byte_size is distinct from old.byte_size or new.run_id is distinct from old.run_id
     or new.observation_id is distinct from old.observation_id
     or new.sample_id is distinct from old.sample_id or new.uploaded_by is distinct from old.uploaded_by
     or new.request_id is distinct from old.request_id or new.created_at is distinct from old.created_at then
    raise exception 'evidence records are never rewritten' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger evidence_identity before update on public.evidence
  for each row execute function private.refuse_evidence_identity_change();

-- ---------------------------------------------------------------------------
-- Review
-- ---------------------------------------------------------------------------
create type public.review_stage as enum ('data', 'expert');
create type public.review_decision as enum ('verified', 'needs_correction', 'invalid');
create type public.annotation_level as enum
  ('observed_fact', 'interpretation', 'hypothesis', 'supported_causal_conclusion');
create type public.confidence_level as enum ('low', 'medium', 'high');

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  stage public.review_stage not null,
  decision public.review_decision not null,
  -- The run revision this decision judged (spec: every review names its revision).
  revision integer not null,
  outcome public.run_outcome,
  note text not null default '',
  reviewer uuid not null references public.profiles (id) on delete restrict,
  decided_at timestamptz not null default now(),
  -- One decision per record revision and stage (QA-015).
  unique (run_id, stage, revision),
  check (decision <> 'verified' or outcome is not null),
  check (decision = 'verified' or length(btrim(note)) > 0)
);

create table public.expert_annotations (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  level public.annotation_level not null,
  statement text not null check (length(btrim(statement)) > 0),
  confidence public.confidence_level not null,
  evidence_ids uuid[] not null default '{}',
  linked_run_ids uuid[] not null default '{}',
  alternatives text not null default '',
  limitations text not null default '',
  author uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  -- An observed fact links its evidence; a causal conclusion links the controlled runs.
  check (level <> 'observed_fact' or cardinality(evidence_ids) > 0),
  check (level <> 'supported_causal_conclusion' or cardinality(linked_run_ids) > 0)
);
create index reviews_run on public.reviews (run_id);
create index expert_annotations_run on public.expert_annotations (run_id);

create trigger reviews_append_only before update or delete on public.reviews
  for each row execute function private.refuse_change();
create trigger expert_annotations_append_only before update or delete on public.expert_annotations
  for each row execute function private.refuse_change();
create trigger audit_reviews after insert on public.reviews
  for each row execute function private.audit_row_change();
create trigger audit_expert_annotations after insert on public.expert_annotations
  for each row execute function private.audit_row_change();

create function private.is_datafield_role(p_role public.app_role) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where am.kind = 'datafield' and mr.role = p_role
  );
$$;

-- Earning hook, defined with the ledgers in the next migration.
create function private.record_earning(p_run uuid) returns void
language plpgsql
set search_path = ''
as $$ begin null; end; $$;

-- Final verification: Verified, or Incomplete when a required scheduled observation was missed.
create function private.finalise_verification(p_run uuid, p_outcome public.run_outcome) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.runs
     set outcome = p_outcome,
         quality_status = case when exists (
             select 1 from public.observations o
             join public.observation_templates t on t.id = o.template_id
             where o.run_id = p_run and o.status = 'missed' and not t.optional)
           then 'incomplete'::public.data_quality else 'verified'::public.data_quality end
   where id = p_run;
  update public.observations set status = 'verified'
   where run_id = p_run and status = 'submitted';
  perform private.record_earning(p_run);
end;
$$;

-- Stage 2: data review. Only the first decision on a revision applies; a second reviewer acting on
-- the same revision, or on a record that changed since they opened it, is refused (QA-015).
create function public.review_run(p_run uuid, p_revision integer, p_decision public.review_decision,
  p_outcome public.run_outcome, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_expert boolean;
  v_id uuid;
begin
  if not (private.is_datafield_role('data_reviewer') or private.is_datafield_role('admin')) then
    raise exception 'only data reviewers review runs' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.revision <> p_revision or r.quality_status <> 'pending_review' or r.expert_status = 'pending' then
    raise exception 'the record changed or was already reviewed; reload it' using errcode = 'P0001', hint = 'QA-015';
  end if;
  insert into public.reviews (run_id, stage, decision, revision, outcome, note, reviewer)
  values (p_run, 'data', p_decision, p_revision, p_outcome, coalesce(btrim(p_note), ''), auth.uid())
  returning id into v_id;

  select expert_verification into v_expert from public.programs where id = r.program_id;
  if p_decision = 'verified' and v_expert then
    update public.runs set expert_status = 'pending', outcome = p_outcome where id = p_run;
  elsif p_decision = 'verified' then
    perform private.finalise_verification(p_run, p_outcome);
  elsif p_decision = 'needs_correction' then
    update public.runs set quality_status = 'needs_correction' where id = p_run;
  else
    update public.runs set quality_status = 'invalid' where id = p_run;
  end if;
  return v_id;
end;
$$;

-- Stage 3: expert verification confirms or changes the outcome.
create function public.expert_verify_run(p_run uuid, p_revision integer, p_decision public.review_decision,
  p_outcome public.run_outcome, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_id uuid;
begin
  if not private.is_datafield_role('expert_reviewer') then
    raise exception 'only expert reviewers verify runs' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.revision <> p_revision or r.expert_status <> 'pending' then
    raise exception 'the record changed or was already verified; reload it' using errcode = 'P0001', hint = 'QA-015';
  end if;
  insert into public.reviews (run_id, stage, decision, revision, outcome, note, reviewer)
  values (p_run, 'expert', p_decision, p_revision, p_outcome, coalesce(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  if p_decision = 'verified' then
    update public.runs set expert_status = 'verified' where id = p_run;
    perform private.finalise_verification(p_run, p_outcome);
  elsif p_decision = 'needs_correction' then
    update public.runs set expert_status = 'not_required', quality_status = 'needs_correction' where id = p_run;
  else
    update public.runs set expert_status = 'not_required', quality_status = 'invalid' where id = p_run;
  end if;
  return v_id;
end;
$$;

-- Graded expert annotation (spec: annotations are graded, not treated as facts).
create function public.add_expert_annotation(p_run uuid, p_level public.annotation_level,
  p_statement text, p_confidence public.confidence_level, p_evidence_ids uuid[],
  p_alternatives text default '', p_limitations text default '', p_linked_run_ids uuid[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_datafield_role('expert_reviewer') then
    raise exception 'only expert reviewers annotate runs' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from unnest(coalesce(p_evidence_ids, '{}')) x
              where not exists (select 1 from public.evidence e where e.id = x and e.run_id = p_run)) then
    raise exception 'linked evidence must belong to this run' using errcode = 'check_violation';
  end if;
  insert into public.expert_annotations (run_id, level, statement, confidence, evidence_ids,
    linked_run_ids, alternatives, limitations, author)
  values (p_run, p_level, btrim(p_statement), p_confidence, coalesce(p_evidence_ids, '{}'),
    coalesce(p_linked_run_ids, '{}'), coalesce(btrim(p_alternatives), ''),
    coalesce(btrim(p_limitations), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.evidence enable row level security;
alter table public.evidence_derivatives enable row level security;
alter table public.reviews enable row level security;
alter table public.expert_annotations enable row level security;

revoke all on public.evidence, public.evidence_derivatives, public.reviews,
  public.expert_annotations from anon, authenticated;
grant select on public.evidence, public.evidence_derivatives, public.reviews,
  public.expert_annotations to authenticated;

create policy evidence_select on public.evidence for select to authenticated
  using (private.can_read_run(run_id));
create policy evidence_derivatives_select on public.evidence_derivatives for select to authenticated
  using (exists (select 1 from public.evidence e where e.id = evidence_id and private.can_read_run(e.run_id)));
-- Review decisions and annotations: Datafield staff, and the manufacturer for its own runs
-- (corrections show the reviewer's instructions).
create policy reviews_select on public.reviews for select to authenticated
  using (private.can_read_run(run_id));
create policy expert_annotations_select on public.expert_annotations for select to authenticated
  using (private.is_datafield_staff());

revoke all on function private.photo_quality_problems(jsonb),
  public.register_evidence(uuid, uuid, uuid, uuid, public.evidence_kind, text, bigint, text, integer,
    integer, public.capture_method, jsonb, text, timestamptz, uuid, text),
  public.confirm_evidence(uuid), public.record_evidence_processing(uuid, text, jsonb, jsonb),
  private.check_observation_photo(), private.refuse_evidence_identity_change(),
  private.is_datafield_role(public.app_role), private.record_earning(uuid),
  private.finalise_verification(uuid, public.run_outcome),
  public.review_run(uuid, integer, public.review_decision, public.run_outcome, text),
  public.expert_verify_run(uuid, integer, public.review_decision, public.run_outcome, text),
  public.add_expert_annotation(uuid, public.annotation_level, text, public.confidence_level, uuid[],
    text, text, uuid[])
  from public;
grant execute on function private.is_datafield_role(public.app_role) to authenticated, service_role;
grant execute on function
  public.register_evidence(uuid, uuid, uuid, uuid, public.evidence_kind, text, bigint, text, integer,
    integer, public.capture_method, jsonb, text, timestamptz, uuid, text),
  public.confirm_evidence(uuid),
  public.review_run(uuid, integer, public.review_decision, public.run_outcome, text),
  public.expert_verify_run(uuid, integer, public.review_decision, public.run_outcome, text),
  public.add_expert_annotation(uuid, public.annotation_level, text, public.confidence_level, uuid[],
    text, text, uuid[])
  to authenticated;
grant execute on function public.record_evidence_processing(uuid, text, jsonb, jsonb) to service_role;
