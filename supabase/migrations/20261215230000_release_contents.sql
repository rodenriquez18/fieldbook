-- Release contents (spec Dataset Studio, step 3 "Choose what goes in: outcome dataset, evaluation
-- set (model predictions vs. outcomes), expert annotations, evidence files, instrument series").
-- The outcome dataset (runs, samples, observations, data dictionary, quality report, manifest) is
-- always included; evidence could already be left out. This adds the evaluation set, expert
-- annotations and instrument data (series summaries and attachments). Each choice is recorded on
-- the release, so a rebuild produces the same files (QA-036).

alter table public.dataset_releases
  add column include_predictions boolean not null default true,
  add column include_annotations boolean not null default true,
  add column include_instruments boolean not null default true;

-- A new release under the current generator. p: {version, uses[], buyer, license, include_partial,
-- include_evidence, include_predictions, include_annotations, include_instruments,
-- protocol_version_ids[], organization_ids[], produced_from, produced_to, held_out_exception}.
create or replace function public.create_dataset_release(p_program uuid, p_generator_version text, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
  v_id uuid;
  v_codes jsonb;
  v_uses text[] := array(select distinct u from jsonb_array_elements_text(coalesce(p -> 'uses', '[]')) u order by u);
  v_partial boolean := coalesce((p ->> 'include_partial')::boolean, false);
  v_versions uuid[] := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p -> 'protocol_version_ids', '[]')) x);
  v_orgs uuid[] := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p -> 'organization_ids', '[]')) x);
  v_from timestamptz := nullif(p ->> 'produced_from', '')::timestamptz;
  v_to timestamptz := nullif(p ->> 'produced_to', '')::timestamptz;
  v_exception text := nullif(btrim(coalesce(p ->> 'held_out_exception', '')), '');
  v_buyer text := nullif(btrim(coalesce(p ->> 'buyer', '')), '');
  v_split public.split_policies;
  v_bad record;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers build releases' using errcode = 'insufficient_privilege';
  end if;
  select program_type into v_type from public.programs where id = p_program;
  if v_type is null then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
  if v_type <> 'real' and cardinality(v_uses) > 0 then
    raise exception 'synthetic and test data are never released for sale, training or evaluation' using errcode = 'P0001';
  end if;
  if v_exception is not null and not private.is_datafield_admin() then
    raise exception 'a held-out policy exception is recorded by an admin' using errcode = 'insufficient_privilege';
  end if;

  select * into v_split from public.split_policies where program_id = p_program;
  if v_uses && array['ai_training', 'evaluation'] then
    if v_split.locked_at is null then
      raise exception 'lock the training / held-out split before a training or evaluation release' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.split_conflicts(p_program)) then
      raise exception 'records of one group are on both sides (grouped-split rule)' using errcode = 'P0001', hint = 'QA-057';
    end if;
  end if;

  select coalesce(jsonb_object_agg(organization_id, 'MFR-' || lpad(n::text, 3, '0')), '{}') into v_codes
    from (select organization_id, row_number() over (order by created_at, organization_id) as n
            from public.assignments where program_id = p_program) x;

  insert into public.dataset_releases (program_id, version, release_kind, status, include_partial, generator_version,
    rules_version, manufacturer_codes, created_by, intended_uses, buyer, license, scope, include_evidence,
    include_predictions, include_annotations, include_instruments,
    held_out_exception, held_out_exception_by, compromised_label)
  values (p_program, p ->> 'version', case when v_type = 'real' then 'commercial' else 'synthetic_demo' end::public.release_kind,
    'building', v_partial, p_generator_version, 'anonymise/v1', v_codes, auth.uid(), v_uses, v_buyer,
    nullif(btrim(coalesce(p ->> 'license', '')), ''),
    jsonb_strip_nulls(jsonb_build_object('protocol_version_ids', p -> 'protocol_version_ids',
      'organization_ids', p -> 'organization_ids', 'produced_from', v_from, 'produced_to', v_to)),
    coalesce((p ->> 'include_evidence')::boolean, true),
    coalesce((p ->> 'include_predictions')::boolean, true),
    coalesce((p ->> 'include_annotations')::boolean, true),
    coalesce((p ->> 'include_instruments')::boolean, true), v_exception,
    case when v_exception is not null then auth.uid() end,
    -- Evaluation data for a buyer who has already received this program's held-out set for training.
    'evaluation' = any (v_uses) and v_buyer is not null
      and exists (select 1 from public.compromised_evaluations c where c.program_id = p_program and c.buyer = v_buyer))
  returning id into v_id;

  insert into public.release_items (release_id, run_id, included, reason, source_revision, quality_status, outcome)
  select v_id, r.id, x.ok,
         case when not x.in_scope then 'outside the release scope'
              when x.pending and r.quality_status in ('verified', 'incomplete') then 'excluded while an agreement amendment is waiting for acceptance'
              else case r.quality_status
                when 'verified' then 'verified'
                when 'incomplete' then case when v_partial then 'incomplete, included as partial'
                                            else 'incomplete, excluded by the partial-data policy' end
                when 'invalid' then 'invalid: excluded'
                else 'not verified yet' end end,
         r.revision, r.quality_status, r.outcome
    from public.runs r
    left join public.assignments a on a.id = r.assignment_id
    cross join lateral (
      select (cardinality(v_versions) = 0 or r.protocol_version_id = any (v_versions))
             and (cardinality(v_orgs) = 0 or a.organization_id = any (v_orgs))
             and (v_from is null or r.produced_at >= v_from) and (v_to is null or r.produced_at < v_to) in_scope,
             a.id is not null and private.amendment_pending(r.program_id, a.organization_id) pending
    ) y0
    cross join lateral (select y0.in_scope, y0.pending,
      y0.in_scope and not y0.pending and (r.quality_status = 'verified' or (r.quality_status = 'incomplete' and v_partial)) ok) x
   where r.program_id = p_program;

  -- QA-037: every intended use must be allowed by the agreement of every included run.
  select string_agg(distinct o.code || ' (' || u || ')', ', ') as missing into v_bad
    from public.release_items ri
    join public.runs r on r.id = ri.run_id
    join public.assignments a on a.id = r.assignment_id
    join public.organizations o on o.id = a.organization_id
    left join public.agreements ag on ag.id = r.agreement_id
    cross join unnest(v_uses) u
   where ri.release_id = v_id and ri.included and not (u = any (coalesce(ag.permitted_uses, '{}')));
  if v_bad.missing is not null then
    raise exception 'the agreements don''t permit this use: %', v_bad.missing using errcode = 'P0001', hint = 'QA-037';
  end if;

  -- Samples: a training release leaves out held-out samples unless an exception is recorded (QA-039);
  -- an evaluation-only release takes the held-out samples.
  insert into public.release_samples (release_id, sample_id, side, included, reason)
  select v_id, s.id, sa.side,
         case when 'ai_training' = any (v_uses) and coalesce(sa.side, 'training') = 'held_out' then v_exception is not null
              when 'evaluation' = any (v_uses) and not 'ai_training' = any (v_uses) then sa.side = 'held_out'
              else true end,
         case when 'ai_training' = any (v_uses) and sa.side = 'held_out'
                then case when v_exception is not null then 'held-out, included under a recorded exception'
                          else 'held-out evaluation sample: excluded from training' end
              when 'evaluation' = any (v_uses) and not 'ai_training' = any (v_uses) and coalesce(sa.side, 'training') <> 'held_out'
                then 'training sample: not part of the evaluation set'
              else 'included' end
    from public.samples s
    join public.release_items ri on ri.run_id = s.run_id and ri.release_id = v_id and ri.included
    left join public.split_assignments sa on sa.sample_id = s.id;
  if v_uses && array['ai_training', 'evaluation'] and exists (
       select 1 from public.release_samples rs where rs.release_id = v_id and rs.side is null) then
    raise exception 'every sample in a training or evaluation release needs a split side' using errcode = 'P0001';
  end if;

  perform public.enqueue_job('release.build', 'release.build:' || v_id::text, jsonb_build_object('release_id', v_id));
  return v_id;
end;
$$;
