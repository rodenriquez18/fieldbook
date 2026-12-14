-- M12 Dataset Studio (spec: Dataset Studio; What we sell).
--   * Grouped splits: the expert sets the grouping level (sample, batch/run, formulation/condition,
--     manufacturer or program) and assigns samples to training or held-out evaluation. A group can
--     never be on both sides (QA-057, QA-058); the assignment is locked before any release uses it.
--   * Releases declare intended uses and a buyer. Every use must be allowed by the agreement of every
--     included run (QA-037). A training release excludes held-out samples unless a policy exception
--     is recorded (QA-039); releasing held-out data for training permanently marks that evaluation
--     set compromised for that buyer, and later evaluation releases to them are labelled (QA-060).
--   * Scope: protocol versions, manufacturers and dates; Incomplete runs only under the partial-data
--     policy, labelled partial (QA-020); rows carry their protocol version and unit (QA-018).
--   * Commercial releases need a scientific sign-off and a data rights review, and every automatic
--     check (identifiers left in files or instrument attachments, QA-019, QA-049) must pass.
--   * Releases pin the generator version and the build input (with the source revision of every
--     run), so a rebuild gives the same files and checksums (QA-036, QA-055, QA-056, QA-062).
--   * Correction and recall: when a run in a released dataset is invalidated or corrected, a
--     correction case lists every affected release and buyer (QA-035).

-- ---------------------------------------------------------------------------
-- Grouped splits
-- ---------------------------------------------------------------------------
create type public.split_level as enum ('sample', 'run', 'condition', 'manufacturer', 'program');
create type public.split_side as enum ('training', 'held_out');

create table public.split_policies (
  program_id uuid primary key references public.programs (id) on delete restrict,
  grouping_level public.split_level not null,
  rationale text not null check (length(btrim(rationale)) > 0),
  set_by uuid not null references public.profiles (id) on delete restrict,
  set_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by uuid references public.profiles (id) on delete restrict
);
create trigger audit_split_policies after insert or update on public.split_policies
  for each row execute function private.audit_row_change();

create table public.split_assignments (
  sample_id uuid primary key references public.samples (id) on delete restrict,
  program_id uuid not null references public.programs (id) on delete restrict,
  side public.split_side not null,
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  assigned_at timestamptz not null default now()
);
create index split_assignments_program on public.split_assignments (program_id);
create trigger audit_split_assignments after insert or update on public.split_assignments
  for each row execute function private.audit_row_change();

-- The group a sample belongs to under the program's grouping level.
create function private.split_group(p_sample uuid, p_level public.split_level) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_level
           when 'sample' then s.id::text
           when 'run' then r.id::text
           when 'condition' then r.design_condition_id::text
           when 'manufacturer' then a.organization_id::text
           else r.program_id::text end
    from public.samples s join public.runs r on r.id = s.run_id
    left join public.assignments a on a.id = r.assignment_id
   where s.id = p_sample;
$$;

-- Groups whose samples are on both sides.
create function public.split_conflicts(p_program uuid) returns table (group_key text, samples integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g, count(*)::int from (
    select private.split_group(sa.sample_id, sp.grouping_level) g, sa.side
      from public.split_assignments sa join public.split_policies sp on sp.program_id = sa.program_id
     where sa.program_id = p_program and (private.is_datafield_staff() or private.is_expert())
  ) x
  group by g having count(distinct side) > 1;
$$;

create function public.set_split_policy(p_program uuid, p_level public.split_level, p_rationale text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_expert() then
    raise exception 'the expert sets the grouping level' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.split_policies where program_id = p_program and locked_at is not null) then
    raise exception 'the split is locked' using errcode = 'P0001';
  end if;
  insert into public.split_policies (program_id, grouping_level, rationale, set_by)
  values (p_program, p_level, btrim(coalesce(p_rationale, '')), auth.uid())
  on conflict (program_id) do update set grouping_level = excluded.grouping_level, rationale = excluded.rationale,
    set_by = excluded.set_by, set_at = now();
  if exists (select 1 from public.split_conflicts(p_program)) then
    raise exception 'at this grouping level some groups would be on both sides; reassign them first'
      using errcode = 'P0001', hint = 'QA-058';
  end if;
end;
$$;

-- Assign samples ([{sample_id, side}]) to training or held-out. Refused once locked, and refused if
-- any group would end up on both sides (QA-057, QA-058).
create function public.assign_split(p_program uuid, p_assignments jsonb) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not private.is_expert() then
    raise exception 'the expert assigns the split' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.split_policies where program_id = p_program) then
    raise exception 'set the grouping level first' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.split_policies where program_id = p_program and locked_at is not null) then
    raise exception 'the split is locked; it can''t change once releases may use it' using errcode = 'P0001';
  end if;
  insert into public.split_assignments (sample_id, program_id, side, assigned_by)
  select (x ->> 'sample_id')::uuid, p_program, (x ->> 'side')::public.split_side, auth.uid()
    from jsonb_array_elements(coalesce(p_assignments, '[]')) x
    join public.samples s on s.id = (x ->> 'sample_id')::uuid
    join public.runs r on r.id = s.run_id and r.program_id = p_program
  on conflict (sample_id) do update set side = excluded.side, assigned_by = excluded.assigned_by, assigned_at = now();
  get diagnostics v_n = row_count;
  if exists (select 1 from public.split_conflicts(p_program)) then
    raise exception 'records of one group would be on both sides (grouped-split rule)'
      using errcode = 'P0001', hint = 'QA-057';
  end if;
  return v_n;
end;
$$;

create function public.lock_split(p_program uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_expert() then
    raise exception 'the expert locks the split' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.split_conflicts(p_program)) then
    raise exception 'resolve groups on both sides before locking' using errcode = 'P0001', hint = 'QA-057';
  end if;
  update public.split_policies set locked_at = coalesce(locked_at, now()), locked_by = coalesce(locked_by, auth.uid())
   where program_id = p_program;
  if not found then
    raise exception 'set the grouping level first' using errcode = 'P0001';
  end if;
  return (select locked_at from public.split_policies where program_id = p_program);
end;
$$;

-- ---------------------------------------------------------------------------
-- Releases: scope, uses, buyer, sign-offs, checks, pinned input
-- ---------------------------------------------------------------------------
alter table public.dataset_releases
  add column intended_uses text[] not null default '{}'
    check (intended_uses <@ array['ai_training', 'evaluation', 'redistribution', 'publication', 'sublicensing']),
  add column buyer text,
  add column license text,
  add column scope jsonb not null default '{}' check (jsonb_typeof(scope) = 'object'),
  add column include_evidence boolean not null default true,
  add column held_out_exception text,
  add column held_out_exception_by uuid references public.profiles (id) on delete restrict,
  add column compromised_label boolean not null default false,
  add column checks jsonb,
  add column source_path text,
  add column source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
  add column rebuild_checked_at timestamptz,
  add column rebuild_matches boolean,
  add column state_note text not null default '',
  add constraint dataset_releases_exception_by check ((held_out_exception is null) = (held_out_exception_by is null));

-- Which samples of the included runs go in, and on which side of the split.
create table public.release_samples (
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  sample_id uuid not null references public.samples (id) on delete restrict,
  side public.split_side,
  included boolean not null,
  reason text not null,
  primary key (release_id, sample_id)
);
create trigger release_samples_append_only before update or delete on public.release_samples
  for each row execute function private.refuse_change();

-- Evaluation sets released for training under an exception, per buyer (QA-060). Permanent.
create table public.compromised_evaluations (
  program_id uuid not null references public.programs (id) on delete restrict,
  buyer text not null check (length(btrim(buyer)) > 0),
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (program_id, buyer)
);
create trigger compromised_evaluations_append_only before update or delete on public.compromised_evaluations
  for each row execute function private.refuse_change();

create type public.signoff_kind as enum ('scientific', 'data_rights');
create table public.release_signoffs (
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  kind public.signoff_kind not null,
  signed_by uuid not null references public.profiles (id) on delete restrict,
  note text not null check (length(btrim(note)) > 0),
  signed_at timestamptz not null default now(),
  primary key (release_id, kind)
);
create trigger release_signoffs_append_only before update or delete on public.release_signoffs
  for each row execute function private.refuse_change();

create table public.release_deliveries (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  buyer text not null check (length(btrim(buyer)) > 0),
  license text not null check (length(btrim(license)) > 0),
  delivered_at timestamptz not null default now(),
  recorded_by uuid not null references public.profiles (id) on delete restrict
);
create trigger release_deliveries_append_only before update or delete on public.release_deliveries
  for each row execute function private.refuse_change();

-- A new release under the current generator. p: {version, uses[], buyer, license, include_partial,
-- include_evidence, protocol_version_ids[], organization_ids[], produced_from, produced_to,
-- held_out_exception}.
create function public.create_dataset_release(p_program uuid, p_generator_version text, p jsonb) returns uuid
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
    held_out_exception, held_out_exception_by, compromised_label)
  values (p_program, p ->> 'version', case when v_type = 'real' then 'commercial' else 'synthetic_demo' end::public.release_kind,
    'building', v_partial, p_generator_version, 'anonymise/v1', v_codes, auth.uid(), v_uses, v_buyer,
    nullif(btrim(coalesce(p ->> 'license', '')), ''),
    jsonb_strip_nulls(jsonb_build_object('protocol_version_ids', p -> 'protocol_version_ids',
      'organization_ids', p -> 'organization_ids', 'produced_from', v_from, 'produced_to', v_to)),
    coalesce((p ->> 'include_evidence')::boolean, true), v_exception,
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

-- Worker only: what must not appear in release files (company names, people, sites, contacts).
create function public.release_identifiers(p_release uuid) returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct x) filter (where length(btrim(x)) >= 4), '{}') from (
    select o.name x from public.dataset_releases d join public.assignments a on a.program_id = d.program_id
      join public.organizations o on o.id = a.organization_id where d.id = p_release
    union all
    select unnest(mc.sites) from public.dataset_releases d join public.assignments a on a.program_id = d.program_id
      join public.manufacturer_capabilities mc on mc.organization_id = a.organization_id where d.id = p_release
    union all
    select mc.safety_contact from public.dataset_releases d join public.assignments a on a.program_id = d.program_id
      join public.manufacturer_capabilities mc on mc.organization_id = a.organization_id where d.id = p_release
    union all
    select p.email from public.dataset_releases d join public.assignments a on a.program_id = d.program_id
      join public.memberships m on m.organization_id = a.organization_id join public.profiles p on p.id = m.user_id
     where d.id = p_release
    union all
    select p.full_name from public.dataset_releases d join public.assignments a on a.program_id = d.program_id
      join public.memberships m on m.organization_id = a.organization_id join public.profiles p on p.id = m.user_id
     where d.id = p_release
  ) ids;
$$;

-- Worker only: record a build with its automatic checks and pinned input.
create function public.record_release_build_v2(p_release uuid, p_manifest jsonb, p_manifest_sha256 text,
  p_storage_prefix text, p_checks jsonb, p_source_path text, p_source_sha256 text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.dataset_releases
     set status = 'built', manifest = p_manifest, manifest_sha256 = lower(p_manifest_sha256),
         storage_prefix = p_storage_prefix, built_at = now(), checks = p_checks,
         source_path = p_source_path, source_sha256 = lower(p_source_sha256)
   where id = p_release and status in ('building', 'built');
  if not found then
    raise exception 'release is not being built' using errcode = 'P0001';
  end if;
end;
$$;

-- Worker only: the result of a rebuild from the pinned input (QA-036).
create function public.record_release_rebuild(p_release uuid, p_manifest_sha256 text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v boolean;
begin
  update public.dataset_releases set rebuild_checked_at = now(), rebuild_matches = (manifest_sha256 = lower(p_manifest_sha256))
   where id = p_release
  returning rebuild_matches into v;
  return v;
end;
$$;

create function public.request_release_rebuild(p_release uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers verify releases' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.dataset_releases where id = p_release and source_path is not null) then
    raise exception 'this release has no pinned build input yet' using errcode = 'P0001';
  end if;
  perform public.enqueue_job('release.rebuild', 'release.rebuild:' || p_release::text || ':' || gen_random_uuid()::text,
                             jsonb_build_object('release_id', p_release));
end;
$$;

-- Scientific sign-off (an expert) and data rights review (an admin standing in for the legal reviewer).
create function public.sign_release(p_release uuid, p_kind public.signoff_kind, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.dataset_releases;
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
  insert into public.release_signoffs (release_id, kind, signed_by, note)
  values (p_release, p_kind, auth.uid(), btrim(coalesce(p_note, '')));
end;
$$;

-- Release: checks passed, sign-offs for commercial releases, buyer and license recorded.
create or replace function public.publish_release(p_release uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.dataset_releases;
  v_failed text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers release datasets' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.dataset_releases where id = p_release for update;
  if not found or d.status <> 'built' then
    raise exception 'only a built release can be released' using errcode = 'P0001';
  end if;
  select string_agg(c ->> 'detail', '; ') into v_failed
    from jsonb_array_elements(coalesce(d.checks, '[]')) c where not (c ->> 'passed')::boolean;
  if v_failed is not null then
    raise exception 'automatic checks failed: %', v_failed using errcode = 'P0001', hint = 'QA-019';
  end if;
  if d.release_kind = 'commercial' then
    if (select count(*) from public.release_signoffs s where s.release_id = p_release) < 2 then
      raise exception 'a commercial release needs the scientific sign-off and the data rights review' using errcode = 'P0001';
    end if;
    if d.buyer is null or d.license is null then
      raise exception 'record the buyer and the license' using errcode = 'P0001';
    end if;
  end if;
  update public.dataset_releases set status = 'released', released_at = now() where id = p_release;
  if d.buyer is not null and d.license is not null then
    insert into public.release_deliveries (release_id, buyer, license, recorded_by) values (p_release, d.buyer, d.license, auth.uid());
  end if;
  -- QA-060: held-out data released for training under an exception compromises that evaluation set.
  if d.held_out_exception is not null and 'ai_training' = any (d.intended_uses) and d.buyer is not null then
    insert into public.compromised_evaluations (program_id, buyer, release_id) values (d.program_id, d.buyer, p_release)
    on conflict do nothing;
  end if;
  return now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Correction and recall (QA-035)
-- ---------------------------------------------------------------------------
create type public.correction_decision as enum ('supersede', 'withdraw', 'recall');

create table public.correction_cases (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  run_id uuid not null references public.runs (id) on delete restrict,
  reason text not null,
  opened_at timestamptz not null default now(),
  decision public.correction_decision,
  decision_note text not null default '',
  decided_by uuid references public.profiles (id) on delete restrict,
  decided_at timestamptz,
  check ((decision is null) = (decided_at is null))
);
create unique index correction_cases_open on public.correction_cases (release_id, run_id) where decision is null;
create trigger correction_cases_no_delete before delete on public.correction_cases
  for each row execute function private.refuse_change();
create trigger audit_correction_cases after insert or update on public.correction_cases
  for each row execute function private.audit_row_change();

create table public.correction_notices (
  case_id uuid not null references public.correction_cases (id) on delete restrict,
  delivery_id uuid not null references public.release_deliveries (id) on delete restrict,
  notified_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_note text not null default '',
  primary key (case_id, delivery_id)
);

-- A run in a released dataset is invalidated, corrected or no longer verified: open a case per release.
create function private.on_released_run_changed() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.revision = old.revision and new.quality_status = old.quality_status then
    return null;
  end if;
  insert into public.correction_cases (release_id, run_id, reason)
  select ri.release_id, new.id,
         case when new.quality_status = 'invalid' then 'run found invalid'
              when new.quality_status <> old.quality_status then format('run changed from %s to %s', old.quality_status, new.quality_status)
              else 'run corrected after release' end
    from public.release_items ri join public.dataset_releases d on d.id = ri.release_id
   where ri.run_id = new.id and ri.included and d.status in ('released', 'superseded', 'withdrawn')
     and new.revision > ri.source_revision
  on conflict (release_id, run_id) where decision is null do nothing;
  return null;
end;
$$;
create trigger runs_released_changed after update of revision, quality_status on public.runs
  for each row execute function private.on_released_run_changed();

-- Decide the case: supersede (a corrected version replaces it), withdraw (no new buyers) or recall
-- (buyers asked to stop). Every buyer who received it gets a notice to acknowledge.
create function public.decide_correction_case(p_case uuid, p_decision public.correction_decision, p_note text) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.correction_cases;
  v_n integer;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers decide correction cases' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.correction_cases where id = p_case for update;
  if not found or c.decision is not null then
    raise exception 'open case not found' using errcode = 'no_data_found';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'record the impact assessment' using errcode = 'check_violation';
  end if;
  update public.correction_cases set decision = p_decision, decision_note = btrim(p_note), decided_by = auth.uid(),
         decided_at = now() where id = p_case;
  update public.dataset_releases
     set status = case p_decision when 'supersede' then 'superseded' when 'withdraw' then 'withdrawn' else 'recalled' end::public.release_status,
         state_note = btrim(p_note)
   where id = c.release_id and status in ('released', 'superseded', 'withdrawn');
  insert into public.correction_notices (case_id, delivery_id)
  select p_case, rd.id from public.release_deliveries rd where rd.release_id = c.release_id
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create function public.acknowledge_correction_notice(p_case uuid, p_delivery uuid, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers record acknowledgements' using errcode = 'insufficient_privilege';
  end if;
  update public.correction_notices set acknowledged_at = now(), acknowledged_note = btrim(coalesce(p_note, ''))
   where case_id = p_case and delivery_id = p_delivery and acknowledged_at is null;
  if not found then
    raise exception 'notice not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security (Dataset Studio is Datafield-internal)
-- ---------------------------------------------------------------------------
alter table public.split_policies enable row level security;
alter table public.split_assignments enable row level security;
alter table public.release_samples enable row level security;
alter table public.compromised_evaluations enable row level security;
alter table public.release_signoffs enable row level security;
alter table public.release_deliveries enable row level security;
alter table public.correction_cases enable row level security;
alter table public.correction_notices enable row level security;
revoke all on public.split_policies, public.split_assignments, public.release_samples, public.compromised_evaluations,
  public.release_signoffs, public.release_deliveries, public.correction_cases, public.correction_notices
  from anon, authenticated;
grant select on public.split_policies, public.split_assignments, public.release_samples, public.compromised_evaluations,
  public.release_signoffs, public.release_deliveries, public.correction_cases, public.correction_notices
  to authenticated;
create policy split_policies_select on public.split_policies for select to authenticated using (private.is_datafield_staff());
create policy split_assignments_select on public.split_assignments for select to authenticated using (private.is_datafield_staff());
create policy release_samples_select on public.release_samples for select to authenticated using (private.is_datafield_staff());
create policy compromised_evaluations_select on public.compromised_evaluations for select to authenticated using (private.is_datafield_staff());
create policy release_signoffs_select on public.release_signoffs for select to authenticated using (private.is_datafield_staff());
create policy release_deliveries_select on public.release_deliveries for select to authenticated using (private.is_datafield_staff());
create policy correction_cases_select on public.correction_cases for select to authenticated using (private.is_datafield_staff());
create policy correction_notices_select on public.correction_notices for select to authenticated using (private.is_datafield_staff());

revoke all on function private.split_group(uuid, public.split_level), public.split_conflicts(uuid),
  public.set_split_policy(uuid, public.split_level, text), public.assign_split(uuid, jsonb), public.lock_split(uuid),
  public.create_dataset_release(uuid, text, jsonb), public.release_identifiers(uuid),
  public.record_release_build_v2(uuid, jsonb, text, text, jsonb, text, text), public.record_release_rebuild(uuid, text),
  public.request_release_rebuild(uuid), public.sign_release(uuid, public.signoff_kind, text),
  private.on_released_run_changed(), public.decide_correction_case(uuid, public.correction_decision, text),
  public.acknowledge_correction_notice(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.split_conflicts(uuid), public.set_split_policy(uuid, public.split_level, text),
  public.assign_split(uuid, jsonb), public.lock_split(uuid), public.create_dataset_release(uuid, text, jsonb),
  public.request_release_rebuild(uuid), public.sign_release(uuid, public.signoff_kind, text),
  public.decide_correction_case(uuid, public.correction_decision, text),
  public.acknowledge_correction_notice(uuid, uuid, text)
  to authenticated;
grant execute on function public.release_identifiers(uuid),
  public.record_release_build_v2(uuid, jsonb, text, text, jsonb, text, text), public.record_release_rebuild(uuid, text)
  to service_role;
