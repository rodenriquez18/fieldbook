-- Expert profile details (spec "Expert reviewers"): each expert's profile records their field,
-- degree or role, years of relevant experience, any conflicts of interest and the program types
-- they may approve. Approvals, verifications and sign-offs are recorded against that profile.
--
-- Who counts as qualified stays a business decision (M0-B): Fieldbook records what the admin
-- enters and enforces only the two things the profile itself states: the program types the
-- expert may approve, and the manufacturers they declared a conflict with.

alter table public.expert_profiles
  add column degree_or_role text not null default '' check (length(degree_or_role) <= 200),
  add column years_experience integer check (years_experience between 0 and 80),
  add column conflicts text not null default '' check (length(conflicts) <= 2000),
  add column conflict_organizations uuid[] not null default '{}',
  -- Existing profiles keep the approvals they could already give; the admin narrows them.
  add column program_types public.program_type[] not null default '{synthetic,internal_test,real}'
    check (not ('draft' = any (program_types))),
  add column updated_at timestamptz not null default now();

-- What an approval, verification or sign-off records about the expert at that moment.
alter table public.expert_approvals add column expert_profile jsonb not null default '{}';
alter table public.release_signoffs add column expert_profile jsonb not null default '{}';

-- The expert's profile as a snapshot, after checking they may act on this program type and, for a
-- run, that they declared no conflict with its manufacturer. Raises with a plain reason otherwise.
create function private.expert_profile_for(p_type public.program_type, p_org uuid default null) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.expert_profiles;
begin
  select * into p from public.expert_profiles where user_id = auth.uid();
  if not found then
    raise exception 'record your expert profile and qualifications first' using errcode = 'P0001';
  end if;
  if not (p_type = any (p.program_types)) then
    raise exception 'your expert profile doesn''t cover % programs', replace(p_type::text, '_', ' ')
      using errcode = 'insufficient_privilege';
  end if;
  if p_org is not null and p_org = any (p.conflict_organizations) then
    raise exception 'you declared a conflict of interest with this manufacturer'
      using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'qualifications', p.qualifications, 'fields', p.fields, 'degree_or_role', p.degree_or_role,
    'years_experience', p.years_experience, 'conflicts', p.conflicts,
    'program_types', to_jsonb(p.program_types), 'synthetic', p.synthetic);
end;
$$;

-- Approval: unchanged except that the profile must cover the program's type, and is snapshotted.
create or replace function public.approve_protocol_version(p_version uuid, p_scope text, p_limitations text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.protocol_versions;
  v_type public.program_type;
  v_profile jsonb;
  v_problem text;
  v_id uuid;
begin
  if not private.is_expert() then
    raise exception 'only expert reviewers approve designs' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.expert_profiles where user_id = auth.uid()) then
    raise exception 'record your expert profile and qualifications first' using errcode = 'P0001';
  end if;
  select * into v from public.protocol_versions where id = p_version;
  if not found then
    raise exception 'protocol version not found' using errcode = 'no_data_found';
  end if;
  select program_type into v_type from public.programs where id = v.program_id;
  if v_type = 'draft' then
    raise exception 'a draft program doesn''t need expert approval' using errcode = 'P0001';
  end if;
  v_profile := private.expert_profile_for(v_type);
  if v.status <> 'draft' then
    raise exception 'only a draft version is approved before publishing' using errcode = 'P0001';
  end if;
  if v.created_by = auth.uid() then
    raise exception 'the designer of a version can''t approve it' using errcode = 'P0001';
  end if;
  v_problem := private.design_errors(p_version);
  if v_problem is not null then
    raise exception 'design check failed: %', v_problem using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.design_warnings(p_version) w where not w.acknowledged) then
    raise exception 'every design warning must be acknowledged by the designer first' using errcode = 'P0001', hint = 'QA-033';
  end if;
  insert into public.expert_approvals (protocol_version_id, expert_id, qualifications, scope, limitations,
    significant_sha256, acknowledged_warnings, expert_profile)
  values (p_version, auth.uid(), v_profile ->> 'qualifications', btrim(p_scope), coalesce(btrim(p_limitations), ''),
    private.significant_sha256(p_version),
    (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'detail', w.detail, 'reason', w.reason)), '[]')
       from public.design_warnings(p_version) w),
    v_profile)
  returning id into v_id;
  return v_id;
end;
$$;

-- Verification of a real program's run is recorded against the expert's profile: it must exist,
-- cover real programs and declare no conflict with the run's manufacturer. Demos and internal
-- tests keep working without a profile, but a declared conflict still applies.
create or replace function public.expert_verify_run(p_run uuid, p_revision integer, p_decision public.review_decision,
  p_outcome public.run_outcome, p_note text default '') returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_type public.program_type;
  v_org uuid;
  v_id uuid;
begin
  if not private.is_datafield_role('expert_reviewer') then
    raise exception 'only expert reviewers verify runs' using errcode = 'insufficient_privilege';
  end if;
  select * into r from public.runs where id = p_run for update;
  if not found then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  select p.program_type, a.organization_id into v_type, v_org
    from public.assignments a join public.programs p on p.id = a.program_id
   where a.id = r.assignment_id;
  if v_type = 'real' or exists (select 1 from public.expert_profiles where user_id = auth.uid()) then
    perform private.expert_profile_for(v_type, v_org);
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

-- Scientific sign-off is recorded against the expert's profile, which must cover the program type.
create or replace function public.sign_release(p_release uuid, p_kind public.signoff_kind, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.dataset_releases;
  v_profile jsonb := '{}';
begin
  select * into d from public.dataset_releases where id = p_release;
  if not found then
    raise exception 'release not found' using errcode = 'no_data_found';
  end if;
  if p_kind = 'scientific' and not private.is_expert() then
    raise exception 'a qualified expert gives the scientific sign-off' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'data_rights' and not private.is_datafield_admin() then
    raise exception 'the data rights review is recorded by an admin' using errcode = 'insufficient_privilege';
  end if;
  if d.status <> 'built' then
    raise exception 'sign a built release' using errcode = 'P0001';
  end if;
  if p_kind = 'scientific' then
    v_profile := private.expert_profile_for((select program_type from public.programs where id = d.program_id));
  end if;
  insert into public.release_signoffs (release_id, kind, signed_by, note, expert_profile)
  values (p_release, p_kind, auth.uid(), btrim(coalesce(p_note, '')), v_profile);
end;
$$;

-- Experts read their own profile; staff read all (unchanged policy). Admins write it.
create or replace function public.save_expert_profile(p_user uuid, p jsonb) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_types public.program_type[];
  v_orgs uuid[];
begin
  if not private.is_datafield_admin() then
    raise exception 'only a Datafield admin records expert profiles' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p ->> 'qualifications', ''))) = 0 then
    raise exception 'record the qualifications' using errcode = 'check_violation';
  end if;
  select coalesce(array_agg(t::public.program_type), '{}') into v_types
    from jsonb_array_elements_text(coalesce(p -> 'program_types', '[]')) t;
  select coalesce(array_agg(o.id), '{}') into v_orgs
    from public.organizations o
   where o.code = any (select jsonb_array_elements_text(coalesce(p -> 'conflict_organizations', '[]')));
  if jsonb_array_length(coalesce(p -> 'conflict_organizations', '[]')) <> cardinality(v_orgs) then
    raise exception 'a conflict names a company code that doesn''t exist' using errcode = 'check_violation';
  end if;
  insert into public.expert_profiles as e (user_id, qualifications, fields, degree_or_role, years_experience,
    conflicts, conflict_organizations, program_types, synthetic, created_by)
  values (p_user, btrim(p ->> 'qualifications'), coalesce(btrim(p ->> 'fields'), ''),
    coalesce(btrim(p ->> 'degree_or_role'), ''), nullif(p ->> 'years_experience', '')::integer,
    coalesce(btrim(p ->> 'conflicts'), ''), v_orgs, v_types, coalesce((p ->> 'synthetic')::boolean, false), auth.uid())
  on conflict (user_id) do update set
    qualifications = excluded.qualifications, fields = excluded.fields, degree_or_role = excluded.degree_or_role,
    years_experience = excluded.years_experience, conflicts = excluded.conflicts,
    conflict_organizations = excluded.conflict_organizations, program_types = excluded.program_types,
    synthetic = excluded.synthetic, updated_at = now();
end;
$$;

revoke all on function private.expert_profile_for(public.program_type, uuid),
  public.save_expert_profile(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_expert_profile(uuid, jsonb) to authenticated;
