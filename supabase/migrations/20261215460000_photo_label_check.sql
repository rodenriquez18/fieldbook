-- The sample's label in check-in photos (spec: Evidence capture > Photography protocol, "The
-- sample's QR label is visible in every frame, which ties the photo to the sample"; Quality check,
-- "Label visible: QR code detected in the frame; required when the protocol asks for it").
-- * A designer can require the label at a check-in, as with a photo or video; it is part of what
--   the expert approves (versions without it hash as before).
-- * The app reads the QR code live on the viewfinder and after capture, and reports the code it read.
--   A photo of a check-in that requires the label without one, or any sample photo showing another
--   sample's label, fails the quality check: it is retaken, or kept with a reason and flagged.
-- * Claude's check reads the label again on the server (label_visible, label_matches).

alter table public.observation_templates add column label_in_photo boolean not null default false;

CREATE OR REPLACE FUNCTION private.significant_sha256(p_version uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select encode(sha256(convert_to((jsonb_build_object(
    'acceptance', pv.acceptance_criteria,
    'safety', pv.safety_stop,
    'variables', (select coalesce(jsonb_agg(jsonb_build_object(
        'key', v.key, 'role', v.role, 'type', v.data_type, 'unit', v.unit, 'stage', v.stage,
        'target', v.target, 'tolerance', v.tolerance, 'levels', v.levels, 'choices', v.choices,
        'expected', jsonb_build_array(v.expected_min, v.expected_max),
        'hard', jsonb_build_array(v.hard_min, v.hard_max), 'method', v.method,
        'alternatives', v.alternative_units, 'config', v.config) order by v.key), '[]')
        from public.variables v where v.protocol_version_id = pv.id),
    'conditions', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'control', c.is_control,
        'targets', c.targets, 'replicates', c.replicates)
        || case when c.formula = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('formula', c.formula) end
        order by c.code), '[]')
        from public.design_conditions c where c.protocol_version_id = pv.id),
    'schedule', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day_offset, 'window', t.window_days,
        'late', t.late_limit_days, 'keys', t.variable_keys, 'photo', t.photo_required,
        'optional', t.optional)
        || case when t.video_required then jsonb_build_object('video', true) else '{}'::jsonb end
        || case when t.label_in_photo then jsonb_build_object('label', true) else '{}'::jsonb end
        order by t.day_offset), '[]')
        from public.observation_templates t where t.protocol_version_id = pv.id)
  ) || case
    when not exists (select 1 from public.formula_ingredients i where i.protocol_version_id = pv.id)
     and not exists (select 1 from public.process_steps s where s.protocol_version_id = pv.id)
    then '{}'::jsonb
    else jsonb_build_object(
      'ingredients', (select coalesce(jsonb_agg(jsonb_build_object('key', i.key, 'name', i.name,
          'unit', i.unit, 'quantity', i.quantity, 'tolerance', i.tolerance_pct,
          'specification', i.specification) order by i.key), '[]')
          from public.formula_ingredients i where i.protocol_version_id = pv.id),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.step_number, 'instruction', s.instruction,
          'equipment', s.approved_equipment_id) order by s.step_number), '[]')
          from public.process_steps s where s.protocol_version_id = pv.id))
  end)::text, 'UTF8')), 'hex')
  from public.protocol_versions pv where pv.id = p_version;
$function$;

CREATE OR REPLACE FUNCTION public.register_evidence(p_request_id uuid, p_run uuid, p_sample uuid, p_observation uuid, p_kind evidence_kind, p_mime_type text, p_byte_size bigint, p_sha256 text, p_width integer, p_height integer, p_capture_method capture_method, p_quality jsonb, p_override_reason text, p_client_captured_at timestamp with time zone, p_capture_session uuid, p_device text)
 RETURNS TABLE(evidence_id uuid, storage_path text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.evidence;
  v_ext text;
  v_path text;
  v_id uuid;
  v_problems text[];
  v_label text;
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
  -- A photo is an image and a video is a video; an in-app video is at most a minute long.
  if (p_kind = 'photo') <> (p_mime_type like 'image/%') then
    raise exception 'a % must be % file', p_kind, case when p_kind = 'photo' then 'an image' else 'a video' end
      using errcode = 'check_violation';
  end if;
  if p_kind = 'video' and p_capture_method = 'in_app'
     and coalesce((p_quality ->> 'duration_s')::numeric, 0) not between 0.5 and 61 then
    raise exception 'a video is between half a second and 60 seconds long' using errcode = 'check_violation';
  end if;
  v_problems := case when p_kind = 'photo' then private.photo_quality_problems(coalesce(p_quality, '{}')) else '{}' end;
  -- The sample's label in the photo (spec: Quality check, "Label visible: QR code detected in the
  -- frame; required when the protocol asks for it"). The app reads the QR code live and after
  -- capture and reports what it read; another sample's label is always a problem.
  if p_kind = 'photo' and p_sample is not null then
    v_label := nullif(btrim(coalesce(p_quality ->> 'label_code', '')), '');
    if v_label is not null and v_label is distinct from (select code from public.samples where id = p_sample) then
      v_problems := v_problems || 'wrong_label'::text;
    elsif v_label is null and exists (
      select 1 from public.observations o join public.observation_templates t on t.id = o.template_id
       where o.id = p_observation and t.label_in_photo) then
      v_problems := v_problems || 'no_label'::text;
    end if;
  end if;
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
$function$;
