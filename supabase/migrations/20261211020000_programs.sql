-- M3.1 Program and protocol (minimal, on the real schema).
-- Spec: "Experiment designer"; "Data model" > Program; "Statuses"; QA-002, QA-004, QA-038.
--
-- * programs carry a program_type; synthetic and internal-test programs can never be sold.
-- * The confidential objective and the model predictions live in their own tables that only
--   Datafield staff can read: RLS protects rows, not columns, so nothing secret sits beside
--   fields a manufacturer may see (QA-002).
-- * A protocol version is locked when published: neither it nor its variables, conditions,
--   sample groups or observation templates can change afterwards. Edits mean a new version (QA-004).
-- * A locked model prediction can't be changed or deleted; a later prediction is a new record (QA-038).

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.program_type as enum ('draft', 'synthetic', 'internal_test', 'real');
create type public.program_status as enum ('designing', 'active', 'closed');
create type public.protocol_status as enum ('draft', 'published');
create type public.variable_role as enum ('independent', 'controlled', 'dependent', 'observed');
create type public.variable_type as enum ('number', 'integer', 'boolean', 'single_choice', 'text', 'photo');
create type public.record_stage as enum ('setup', 'production', 'observation');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  -- Three digits, used in sample IDs: FB-{code}-R001-S01.
  code text not null unique check (code ~ '^[0-9]{3}$'),
  name text not null check (length(btrim(name)) > 0),
  program_type public.program_type not null,
  status public.program_status not null default 'designing',
  -- Expert verification is mandatory for real programs, optional otherwise.
  expert_verification boolean not null default true,
  created_at timestamptz not null default now(),
  check (program_type <> 'real' or expert_verification)
);

-- Never readable by manufacturers (QA-002).
create table public.program_confidential (
  program_id uuid primary key references public.programs (id) on delete cascade,
  research_question text not null default '',
  hypothesis text not null default '',
  target_capability text not null default '',
  intended_use text not null default ''
);

create table public.protocol_versions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  version integer not null check (version > 0),
  status public.protocol_status not null default 'draft',
  acceptance_criteria text not null default '',
  safety_stop text not null default '',
  photo_protocol text not null default '',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (program_id, version),
  check ((status = 'published') = (published_at is not null))
);

create table public.variables (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name text not null check (length(btrim(name)) > 0),
  role public.variable_role not null,
  data_type public.variable_type not null,
  unit text,
  stage public.record_stage not null,
  target numeric,
  tolerance numeric check (tolerance is null or tolerance >= 0),
  levels numeric[],
  choices text[],
  expected_min numeric,
  expected_max numeric,
  -- Physically impossible outside these: blocked, not flagged (spec: Validation, REQ-01).
  hard_min numeric,
  hard_max numeric,
  method text not null default '',
  sort_order integer not null default 0,
  unique (protocol_version_id, key),
  check (data_type not in ('number', 'integer') or unit is not null),
  check (expected_min is null or expected_max is null or expected_min <= expected_max),
  check (hard_min is null or hard_max is null or hard_min <= hard_max)
);

create table public.design_conditions (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  code text not null check (code ~ '^[A-Z][A-Za-z0-9]{0,15}$'),
  label text not null default '',
  is_control boolean not null default false,
  -- Target per independent variable key, e.g. {"cure_temperature": 25, "humidity_exposure": 90}.
  targets jsonb not null default '{}' check (jsonb_typeof(targets) = 'object'),
  replicates integer not null default 1 check (replicates > 0),
  unique (protocol_version_id, code)
);

create table public.sample_groups (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  samples_per_run integer not null check (samples_per_run between 1 and 99),
  container text not null default '',
  storage text not null default ''
);

create table public.observation_templates (
  id uuid primary key default gen_random_uuid(),
  protocol_version_id uuid not null references public.protocol_versions (id) on delete cascade,
  day_offset integer not null check (day_offset >= 0),
  window_days integer not null default 1 check (window_days >= 0),
  late_limit_days integer not null default 2 check (late_limit_days >= 0),
  -- Dependent variable keys measured at this observation.
  variable_keys text[] not null default '{}',
  photo_required boolean not null default false,
  optional boolean not null default false,
  unique (protocol_version_id, day_offset)
);

-- Never readable by manufacturers (QA-002). Locked before the first run; then immutable (QA-038).
create table public.model_predictions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  protocol_version_id uuid not null references public.protocol_versions (id) on delete restrict,
  provider text not null,
  model_id text not null,
  predicted_at timestamptz not null default now(),
  system_instructions text not null default '',
  prompt text not null,
  context text not null default '',
  tools text not null default '',
  config jsonb not null default '{}',
  response text not null default '',
  -- Structured prediction per design condition code, e.g. {"C2": {"no_blistering_day_30": true}}.
  predictions jsonb not null check (jsonb_typeof(predictions) = 'object'),
  confidence numeric check (confidence is null or confidence between 0 and 1),
  rubric_version text not null,
  locked_at timestamptz,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check ((locked_at is null) = (sha256 is null))
);

create index protocol_versions_program on public.protocol_versions (program_id);
create index variables_protocol on public.variables (protocol_version_id);
create index design_conditions_protocol on public.design_conditions (protocol_version_id);
create index model_predictions_program on public.model_predictions (program_id);

-- ---------------------------------------------------------------------------
-- Locks
-- ---------------------------------------------------------------------------

-- A published protocol version never changes (QA-004).
create function private.refuse_published_protocol_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'draft' then
    return new;  -- drafts are editable, including the publish itself
  end if;
  if tg_op = 'DELETE' and old.status = 'draft' then
    return old;
  end if;
  raise exception 'protocol version % is published and locked; create a new version', old.version
    using errcode = 'P0001', hint = 'QA-004';
end;
$$;
create trigger protocol_versions_locked before update or delete on public.protocol_versions
  for each row execute function private.refuse_published_protocol_change();

-- Children of a published version can't be added, changed or removed (QA-004).
create function private.refuse_locked_protocol_child() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.protocol_version_id else new.protocol_version_id end;
begin
  if exists (select 1 from public.protocol_versions pv where pv.id = v_id and pv.status = 'published')
     or (tg_op = 'UPDATE' and exists (
           select 1 from public.protocol_versions pv
           where pv.id = old.protocol_version_id and pv.status = 'published')) then
    raise exception 'protocol version is published and locked; create a new version'
      using errcode = 'P0001', hint = 'QA-004';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger variables_locked before insert or update or delete on public.variables
  for each row execute function private.refuse_locked_protocol_child();
create trigger design_conditions_locked before insert or update or delete on public.design_conditions
  for each row execute function private.refuse_locked_protocol_child();
create trigger sample_groups_locked before insert or update or delete on public.sample_groups
  for each row execute function private.refuse_locked_protocol_child();
create trigger observation_templates_locked before insert or update or delete on public.observation_templates
  for each row execute function private.refuse_locked_protocol_child();

-- A locked prediction is immutable (QA-038). Locking itself is an update from unlocked.
create function private.refuse_locked_prediction_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.locked_at is null and tg_op = 'UPDATE' then
    return new;
  end if;
  if old.locked_at is null and tg_op = 'DELETE' then
    return old;
  end if;
  raise exception 'model prediction is locked; record a new prediction instead'
    using errcode = 'P0001', hint = 'QA-038';
end;
$$;
create trigger model_predictions_locked before update or delete on public.model_predictions
  for each row execute function private.refuse_locked_prediction_change();

-- SHA-256 of a prediction's canonical content (jsonb keys are stored sorted).
create function private.prediction_sha256(v public.model_predictions) returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'provider', v.provider, 'model_id', v.model_id, 'predicted_at', v.predicted_at,
    'system_instructions', v.system_instructions, 'prompt', v.prompt, 'context', v.context,
    'tools', v.tools, 'config', v.config, 'response', v.response, 'predictions', v.predictions,
    'confidence', v.confidence, 'rubric_version', v.rubric_version,
    'protocol_version_id', v.protocol_version_id)::text, 'UTF8')), 'hex');
$$;

-- Lock a prediction: timestamp plus SHA-256 of its canonical content.
create function public.lock_model_prediction(p_prediction uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.model_predictions;
  v_hash text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers lock predictions' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.model_predictions where id = p_prediction for update;
  if not found then
    raise exception 'prediction not found' using errcode = 'no_data_found';
  end if;
  if v.locked_at is not null then
    return v.sha256;
  end if;
  v_hash := private.prediction_sha256(v);
  update public.model_predictions set locked_at = now(), sha256 = v_hash where id = p_prediction;
  return v_hash;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

-- Datafield staff who design programs: admins and program designers.
create function private.is_designer() returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.active_memberships() am
    join public.membership_roles mr on mr.membership_id = am.membership_id
    where am.kind = 'datafield' and mr.role in ('admin', 'program_designer')
  );
$$;

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create trigger audit_programs after insert or update or delete on public.programs
  for each row execute function private.audit_row_change();
create trigger audit_protocol_versions after insert or update or delete on public.protocol_versions
  for each row execute function private.audit_row_change();
create trigger audit_model_predictions after insert or update or delete on public.model_predictions
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.programs enable row level security;
alter table public.program_confidential enable row level security;
alter table public.protocol_versions enable row level security;
alter table public.variables enable row level security;
alter table public.design_conditions enable row level security;
alter table public.sample_groups enable row level security;
alter table public.observation_templates enable row level security;
alter table public.model_predictions enable row level security;

revoke all on public.programs, public.program_confidential, public.protocol_versions,
  public.variables, public.design_conditions, public.sample_groups,
  public.observation_templates, public.model_predictions from anon, authenticated;

grant select, insert, update on public.programs, public.program_confidential,
  public.protocol_versions, public.model_predictions to authenticated;
grant select, insert, update, delete on public.variables, public.design_conditions,
  public.sample_groups, public.observation_templates to authenticated;

revoke all on function private.refuse_published_protocol_change(),
  private.refuse_locked_protocol_child(), private.refuse_locked_prediction_change(),
  private.is_designer(), public.lock_model_prediction(uuid),
  private.prediction_sha256(public.model_predictions) from public;
grant execute on function private.is_designer() to authenticated, service_role;
grant execute on function public.lock_model_prediction(uuid) to authenticated;

-- Confidential tables: Datafield staff read; designers write. Manufacturers: nothing (QA-002).
create policy program_confidential_select on public.program_confidential for select to authenticated
  using (private.is_datafield_staff());
create policy program_confidential_write on public.program_confidential for insert to authenticated
  with check (private.is_designer());
create policy program_confidential_update on public.program_confidential for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy model_predictions_select on public.model_predictions for select to authenticated
  using (private.is_datafield_staff());
create policy model_predictions_insert on public.model_predictions for insert to authenticated
  with check (private.is_designer());
create policy model_predictions_update on public.model_predictions for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

-- Programs and protocols: staff see all; designers write. Manufacturer access is added with
-- assignments (next migration), limited to programs they are assigned to.
create policy programs_select_staff on public.programs for select to authenticated
  using (private.is_datafield_staff());
create policy programs_insert on public.programs for insert to authenticated
  with check (private.is_designer());
create policy programs_update on public.programs for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy protocol_versions_select_staff on public.protocol_versions for select to authenticated
  using (private.is_datafield_staff());
create policy protocol_versions_insert on public.protocol_versions for insert to authenticated
  with check (private.is_designer());
create policy protocol_versions_update on public.protocol_versions for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy variables_select_staff on public.variables for select to authenticated
  using (private.is_datafield_staff());
create policy variables_write on public.variables for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy design_conditions_select_staff on public.design_conditions for select to authenticated
  using (private.is_datafield_staff());
create policy design_conditions_write on public.design_conditions for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy sample_groups_select_staff on public.sample_groups for select to authenticated
  using (private.is_datafield_staff());
create policy sample_groups_write on public.sample_groups for all to authenticated
  using (private.is_designer()) with check (private.is_designer());
create policy observation_templates_select_staff on public.observation_templates for select to authenticated
  using (private.is_datafield_staff());
create policy observation_templates_write on public.observation_templates for all to authenticated
  using (private.is_designer()) with check (private.is_designer());

-- ---------------------------------------------------------------------------
-- Publish: check the design, then lock the version (spec: designer step 8).
-- ---------------------------------------------------------------------------
create function public.publish_protocol_version(p_version uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.protocol_versions;
  v_type public.program_type;
  v_problem text;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers publish protocols' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.protocol_versions where id = p_version for update;
  if not found then
    raise exception 'protocol version not found' using errcode = 'no_data_found';
  end if;
  if v.status = 'published' then
    return v.published_at;
  end if;
  select program_type into v_type from public.programs where id = v.program_id;
  -- Real programs need an expert approval of this exact version (QA-031, built in M4).
  if v_type = 'real' then
    raise exception 'a real program needs expert approval before publishing'
      using errcode = 'P0001', hint = 'QA-031';
  end if;

  select string_agg(problem, '; ') into v_problem from (
    select format('independent variable %s needs at least 2 levels', key) as problem
      from public.variables
     where protocol_version_id = p_version and role = 'independent'
       and coalesce(cardinality(levels), 0) < 2
    union all
    select format('dependent variable %s is never observed', key)
      from public.variables var
     where var.protocol_version_id = p_version and var.role = 'dependent'
       and not exists (select 1 from public.observation_templates ot
                        where ot.protocol_version_id = p_version
                          and (var.key = any (ot.variable_keys)
                               or (var.data_type = 'photo' and ot.photo_required)))
    union all
    select 'the design has no conditions'
     where not exists (select 1 from public.design_conditions where protocol_version_id = p_version)
    union all
    select 'the sampling plan is empty'
     where not exists (select 1 from public.sample_groups where protocol_version_id = p_version)
  ) problems;
  if v_problem is not null then
    raise exception 'design check failed: %', v_problem using errcode = 'check_violation';
  end if;

  update public.protocol_versions set status = 'published', published_at = now() where id = p_version;
  return now();
end;
$$;
revoke all on function public.publish_protocol_version(uuid) from public;
grant execute on function public.publish_protocol_version(uuid) to authenticated;
