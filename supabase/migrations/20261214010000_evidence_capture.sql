-- M7 Evidence capture (database part).
-- Spec: "Evidence capture" (perceptual hash, AI-assisted review), "Review, verification and
-- anti-fraud" (duplicate detection). Exit: QA-010 to QA-012, QA-023, QA-044.
--
-- * Exact duplicates were flagged since M3 (same SHA-256). The worker now also records a perceptual
--   hash (64-bit difference hash); a near-identical photo on another run is flagged (QA-010).
-- * After processing, a Claude review job runs. Its structured result is stored with the model,
--   model version and prompt version. Claude flags; people decide: nothing waits on it, and when the
--   provider is down or not configured the evidence is kept and human review works (QA-012).
-- * Originals stay in a private bucket with no storage policies: nobody reads them through the API;
--   the app hands out short-lived signed URLs only after the database says the person may see the
--   run (QA-044, tested in 120-evidence-capture).

alter table public.evidence
  add column phash text check (phash is null or phash ~ '^[0-9a-f]{16}$');
create index evidence_phash on public.evidence (phash) where phash is not null;

create type public.ai_review_status as enum ('completed', 'unavailable');

create table public.ai_reviews (
  id uuid primary key default gen_random_uuid(),
  evidence_id uuid not null references public.evidence (id) on delete restrict,
  status public.ai_review_status not null,
  provider text not null default 'anthropic',
  -- The model requested, the model that answered (from the response) and our prompt version.
  model text not null,
  model_version text not null default '',
  prompt_version text not null,
  result jsonb not null default '{}' check (jsonb_typeof(result) = 'object'),
  detail text not null default '',
  created_at timestamptz not null default now(),
  unique (evidence_id, prompt_version)
);
create index ai_reviews_evidence on public.ai_reviews (evidence_id);
create trigger ai_reviews_append_only before update or delete on public.ai_reviews
  for each row execute function private.refuse_change();

-- Worker only: the perceptual hash. Near-identical photos on other runs are flagged (QA-010); then
-- the Claude review is queued.
create function public.record_evidence_phash(p_evidence uuid, p_phash text) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.evidence;
  v_match record;
  v_count integer := 0;
begin
  select * into e from public.evidence where id = p_evidence for update;
  if not found then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  if p_phash !~ '^[0-9a-f]{16}$' then
    raise exception 'phash must be 16 hex characters' using errcode = 'check_violation';
  end if;
  update public.evidence set phash = p_phash where id = p_evidence;
  -- Hamming distance of at most 6 bits of 64: the same scene photographed again or re-saved.
  for v_match in
    select o.id, o.run_id, r.code as run_code
      from public.evidence o join public.runs r on r.id = o.run_id
     where o.phash is not null and o.id <> e.id and o.run_id <> e.run_id and o.sha256 <> e.sha256
       and bit_count(('x' || o.phash)::bit(64) # ('x' || p_phash)::bit(64)) <= 6
     limit 5
  loop
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (e.run_id, e.sample_id, e.observation_id, 'near_duplicate_evidence',
            format('Photo looks almost identical to one on run %s', v_match.run_code), 4);
    v_count := v_count + 1;
  end loop;
  if e.kind = 'photo' then
    perform public.enqueue_job('evidence.ai_review', 'evidence.ai_review:' || p_evidence::text,
                               jsonb_build_object('evidence_id', p_evidence));
  end if;
  return v_count;
end;
$$;

-- Worker only: store Claude's structured review. Concerning answers become review flags with low
-- weight; the result itself is shown to reviewers. 'unavailable' records that no review ran.
create function public.record_ai_review(p_evidence uuid, p_status public.ai_review_status, p_model text,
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
    if jsonb_array_length(coalesce(p_result -> 'image_problems', '[]')) > 0 then
      insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
      values (e.run_id, e.sample_id, e.observation_id, 'ai_image_problem',
              (select string_agg(x, ', ') from jsonb_array_elements_text(p_result -> 'image_problems') x), 1);
    end if;
  end if;
  return v_id;
end;
$$;

alter table public.ai_reviews enable row level security;
revoke all on public.ai_reviews from anon, authenticated;
grant select on public.ai_reviews to authenticated;
-- AI flags are for Datafield's reviewers.
create policy ai_reviews_select on public.ai_reviews for select to authenticated
  using (private.is_datafield_staff());

create trigger audit_ai_reviews after insert on public.ai_reviews
  for each row execute function private.audit_row_change();

revoke all on function public.record_evidence_phash(uuid, text),
  public.record_ai_review(uuid, public.ai_review_status, text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.record_evidence_phash(uuid, text),
  public.record_ai_review(uuid, public.ai_review_status, text, text, text, jsonb, text)
  to service_role;
