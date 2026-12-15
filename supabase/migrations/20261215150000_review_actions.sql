-- Review and schedule actions from the spec that weren't built yet.
--
-- * EC-19: "supervisor or admin can extend one observation with a note" (weekend or holiday).
-- * Protocol-breaking deviations: "A designer may mark specific deviations as protocol-breaking
--   (for example the wrong ingredient), which moves the run to Invalid for that design."
-- * Data review "Needs correction (with field-level instructions)".

-- ---------------------------------------------------------------------------
-- EC-19: extend one observation
-- ---------------------------------------------------------------------------
alter table public.observations
  add column extended_by uuid references public.profiles (id) on delete restrict,
  add column extended_at timestamptz,
  add column extension_note text,
  add constraint observations_extension check ((extended_at is null) = (extension_note is null));

create function public.extend_observation(p_observation uuid, p_days integer, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observations;
  v_org uuid;
begin
  select ob.* into o from public.observations ob where ob.id = p_observation for update;
  if o.id is null then
    raise exception 'observation not found' using errcode = 'no_data_found';
  end if;
  select a.organization_id into v_org from public.runs r join public.assignments a on a.id = r.assignment_id
   where r.id = o.run_id;
  if not (private.is_datafield_admin() or private.has_role(v_org, 'supervisor')
          or private.has_role(v_org, 'company_owner')) then
    raise exception 'only a supervisor, the company owner or a Datafield admin extends an observation'
      using errcode = 'insufficient_privilege';
  end if;
  if o.kind <> 'scheduled' or o.status <> 'scheduled' then
    raise exception 'only an observation that is still open can be extended' using errcode = 'P0001';
  end if;
  if o.extended_at is not null then
    raise exception 'this observation was already extended once' using errcode = 'P0001', hint = 'EC-19';
  end if;
  if p_days is null or p_days not between 1 and 7 then
    raise exception 'extend by 1 to 7 days' using errcode = 'check_violation';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'say why (for example a public holiday)' using errcode = 'check_violation';
  end if;
  update public.observations
     set window_end = window_end + make_interval(days => p_days),
         late_until = late_until + make_interval(days => p_days),
         extended_by = auth.uid(), extended_at = now(), extension_note = btrim(p_note)
   where id = o.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Protocol-breaking deviations
-- ---------------------------------------------------------------------------
alter table public.deviations
  add column protocol_breaking_reason text,
  add column protocol_breaking_by uuid references public.profiles (id) on delete restrict,
  add column protocol_breaking_at timestamptz,
  add constraint deviations_protocol_breaking check (
    protocol_breaking = (protocol_breaking_at is not null)
    and (not protocol_breaking or length(btrim(coalesce(protocol_breaking_reason, ''))) > 0));

create function public.mark_deviation_protocol_breaking(p_deviation uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.deviations;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers mark deviations protocol-breaking' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'say why the deviation breaks the protocol' using errcode = 'check_violation';
  end if;
  select * into d from public.deviations where id = p_deviation for update;
  if d.id is null then
    raise exception 'deviation not found' using errcode = 'no_data_found';
  end if;
  if d.protocol_breaking then
    raise exception 'already marked protocol-breaking' using errcode = 'P0001';
  end if;
  update public.deviations
     set protocol_breaking = true, protocol_breaking_reason = btrim(p_reason),
         protocol_breaking_by = auth.uid(), protocol_breaking_at = now()
   where id = d.id;
  perform private.add_flag(d.run_id, 'protocol_breaking', btrim(p_reason), 5, null, null, d.measurement_id);
  -- Invalid for this design. The data stays; earnings and releases react through their triggers.
  update public.runs
     set quality_status = 'invalid', expert_status = 'not_required', revision = revision + 1
   where id = d.run_id and quality_status <> 'invalid';
end;
$$;

-- ---------------------------------------------------------------------------
-- Needs correction with field-level instructions
-- ---------------------------------------------------------------------------
alter table public.reviews
  add column field_instructions jsonb not null default '[]'
    check (jsonb_typeof(field_instructions) = 'array' and jsonb_array_length(field_instructions) <= 50);
-- Needs correction or Invalid still need instructions: a note, or (now) instructions on fields.
alter table public.reviews drop constraint reviews_check1;
alter table public.reviews add constraint reviews_instructions check (
  decision = 'verified' or length(btrim(note)) > 0 or jsonb_array_length(field_instructions) > 0);

drop function public.review_run(uuid, integer, public.review_decision, public.run_outcome, text);
create function public.review_run(p_run uuid, p_revision integer, p_decision public.review_decision,
  p_outcome public.run_outcome, p_note text default '', p_fields jsonb default '[]') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_expert boolean;
  v_id uuid;
  v_fields jsonb := coalesce(p_fields, '[]');
  f jsonb;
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
  -- Field-level instructions: only with Needs correction, each on a current value of this run.
  if jsonb_typeof(v_fields) <> 'array' or jsonb_array_length(v_fields) > 50 then
    raise exception 'too many field instructions' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(v_fields) > 0 and p_decision <> 'needs_correction' then
    raise exception 'field instructions go with Needs correction' using errcode = 'check_violation';
  end if;
  for f in select * from jsonb_array_elements(v_fields) loop
    if length(btrim(coalesce(f ->> 'instruction', ''))) not between 1 and 500
       or not exists (select 1 from public.measurements m
                       where m.id = (f ->> 'measurement_id')::uuid and m.run_id = p_run and m.superseded_by is null) then
      raise exception 'each field instruction needs a current value of this run and a short text'
        using errcode = 'check_violation';
    end if;
  end loop;
  insert into public.reviews (run_id, stage, decision, revision, outcome, note, reviewer, field_instructions)
  values (p_run, 'data', p_decision, p_revision, p_outcome, coalesce(btrim(p_note), ''), auth.uid(),
          (select coalesce(jsonb_agg(jsonb_build_object('measurement_id', x ->> 'measurement_id',
                                                        'instruction', btrim(x ->> 'instruction'))), '[]')
             from jsonb_array_elements(v_fields) x))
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

revoke all on function public.extend_observation(uuid, integer, text),
  public.mark_deviation_protocol_breaking(uuid, text),
  public.review_run(uuid, integer, public.review_decision, public.run_outcome, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.extend_observation(uuid, integer, text),
  public.mark_deviation_protocol_breaking(uuid, text),
  public.review_run(uuid, integer, public.review_decision, public.run_outcome, text, jsonb)
  to authenticated, service_role;
