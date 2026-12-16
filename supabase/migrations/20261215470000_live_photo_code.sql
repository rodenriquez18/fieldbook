-- Claude reads the one-time code in live photos (spec: Detection and audit controls, "Random
-- evidence requests: the app asks for a live photo of a specific sample within a time limit,
-- showing a one-time code displayed in the app"). When a request is answered, Claude checks the
-- photo for that code (its own prompt version, beside the usual photo check). A code that is
-- missing or different flags the run for the reviewer; Claude flags, people decide (QA-012: when
-- Claude is down the photo is reviewed by people as before).

create or replace function public.answer_evidence_request(p_request uuid, p_evidence uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.evidence_requests;
  e public.evidence;
begin
  select * into q from public.evidence_requests where id = p_request for update;
  if not found or not private.can_record_on_run(q.run_id) then
    raise exception 'evidence request not found' using errcode = 'no_data_found';
  end if;
  if q.status = 'answered' and q.evidence_id = p_evidence then
    return q.answered_at;
  end if;
  if q.status <> 'requested' or now() >= q.due_at then
    raise exception 'this evidence request has expired' using errcode = 'P0001', hint = 'QA-029';
  end if;
  select * into e from public.evidence where id = p_evidence;
  if not found or e.sample_id is distinct from q.sample_id or e.kind <> 'photo' or e.status <> 'received'
     or e.capture_method <> 'in_app' or e.created_at < q.requested_at then
    raise exception 'answer with a photo of this sample taken in the app after the request' using errcode = 'check_violation';
  end if;
  update public.evidence_requests set status = 'answered', evidence_id = p_evidence, answered_at = now()
   where id = p_request;
  -- Claude reads the one-time code held in frame (its own check, beside the usual photo check).
  perform public.enqueue_job('evidence.ai_review', 'evidence.ai_review:live_code:' || p_evidence::text,
                             jsonb_build_object('evidence_id', p_evidence, 'live_code', true));
  return now();
end;
$$;

create or replace function public.record_ai_review(p_evidence uuid, p_status public.ai_review_status, p_model text,
  p_model_version text, p_prompt_version text, p_result jsonb, p_detail text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.evidence;
  v_id uuid;
begin
  select * into e from public.evidence where id = p_evidence;
  if not found then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  insert into public.ai_reviews (evidence_id, status, model, model_version, prompt_version, result, detail)
  values (p_evidence, p_status, p_model, coalesce(p_model_version, ''), p_prompt_version,
          coalesce(p_result, '{}'), left(coalesce(p_detail, ''), 500))
  on conflict (evidence_id, prompt_version) do nothing
  returning id into v_id;
  if v_id is null then
    return (select id from public.ai_reviews where evidence_id = p_evidence and prompt_version = p_prompt_version);
  end if;
  if p_status = 'completed' then
    if (p_result ->> 'label_visible') = 'false' then
      insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
      values (e.run_id, e.sample_id, e.observation_id, 'ai_label_not_visible', 'Claude could not see the sample label', 2);
    elsif (p_result ->> 'label_matches') = 'false' then
      insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
      values (e.run_id, e.sample_id, e.observation_id, 'ai_label_mismatch',
              'Claude read a different sample ID on the label: ' || coalesce(p_result ->> 'label_text', ''), 4);
    end if;
    -- A live photo: the one-time code must be in frame and match the request.
    if p_result ? 'code_matches' and (p_result ->> 'code_matches') is distinct from 'true' then
      insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
      values (e.run_id, e.sample_id, e.observation_id, 'ai_code_mismatch',
              case when nullif(btrim(coalesce(p_result ->> 'code_text', '')), '') is null
                   then 'Claude could not read the one-time code in the live photo'
                   else 'Claude read a different one-time code: ' || (p_result ->> 'code_text') end, 4);
    end if;
    if jsonb_array_length(coalesce(p_result -> 'image_problems', '[]')) > 0 then
      insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
      values (e.run_id, e.sample_id, e.observation_id, 'ai_image_problem',
              (select string_agg(x, ', ') from jsonb_array_elements_text(p_result -> 'image_problems') x), 1);
    end if;
  end if;
  return v_id;
end;
$$;
