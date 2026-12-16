-- Video evidence, part 2 (spec: Evidence capture; dataset layout "evidence/ approved photos and video
-- (metadata scrubbed)"). The worker (ffmpeg, Rod's choice of a background worker) makes, for each
-- received video:
--   scrubbed  the video re-packed with every metadata tag, chapter and audio track removed;
--   frame_1..3 three still frames (start, middle, end) for Claude's check and for reviewers.
-- The original is never modified. Once processed, the video is queued for Claude's check on its
-- frames (photos are queued after their near-duplicate check, as before).

alter table public.evidence_derivatives drop constraint evidence_derivatives_kind_check;
alter table public.evidence_derivatives add constraint evidence_derivatives_kind_check
  check (kind in ('thumbnail', 'display', 'scrubbed', 'frame_1', 'frame_2', 'frame_3'));

-- The derivatives bucket takes the scrubbed videos too, up to the originals' 50 MB limit.
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/webp', 'video/mp4', 'video/webm'],
       file_size_limit = 52428800
 where id = 'evidence-derivatives';

create or replace function public.record_evidence_processing(p_evidence uuid, p_sha256 text,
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
  -- A video with its frames goes to Claude's check (the job key makes repeats a no-op).
  if e.kind = 'video' and exists (
    select 1 from public.evidence_derivatives where evidence_id = p_evidence and kind = 'frame_2'
  ) then
    perform public.enqueue_job('evidence.ai_review', 'evidence.ai_review:' || p_evidence::text,
                               jsonb_build_object('evidence_id', p_evidence));
  end if;
end;
$$;

revoke execute on function public.record_evidence_processing(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.record_evidence_processing(uuid, text, jsonb, jsonb) to service_role;
