-- M3.5 Money (simulation only for synthetic programs) and dataset releases (minimal).
-- Spec: "Payments" > ledger states, ceiling, synthetic programs never touch real money;
-- "Dataset Studio"; "Data model" > Money, Data products. QA-053, QA-059, QA-005, QA-036, QA-056.
--
-- * Real and simulated money are separate tables. The database refuses any real ledger row or
--   payment linked to a synthetic, internal-test or draft program, and any simulation row linked
--   to a real program (QA-053). Both are append-only with unique idempotency keys.
-- * Earnings never depend on the outcome: a Failed run that is verified earns in full (QA-005).
-- * Earnings can't exceed the assignment's contract value.
-- * A synthetic program's data can only go into a release labelled synthetic; a commercial
--   release takes real programs only. A released dataset is locked.

create type public.ledger_kind as enum
  ('earned', 'payable', 'approved', 'released', 'confirmed', 'void', 'reversal', 'variance');

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  run_id uuid references public.runs (id) on delete restrict,
  kind public.ledger_kind not null,
  amount_minor bigint not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  idempotency_key text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Same shape; for synthetic demos and internal tests only (spec: simulation ledger).
create table public.simulation_ledger_entries (like public.ledger_entries including defaults including constraints);
alter table public.simulation_ledger_entries add primary key (id),
  add unique (idempotency_key),
  add foreign key (program_id) references public.programs (id) on delete restrict,
  add foreign key (assignment_id) references public.assignments (id) on delete restrict,
  add foreign key (organization_id) references public.organizations (id) on delete restrict,
  add foreign key (run_id) references public.runs (id) on delete restrict;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  idempotency_key text not null unique,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index ledger_entries_assignment on public.ledger_entries (assignment_id);
create index simulation_ledger_entries_assignment on public.simulation_ledger_entries (assignment_id);

-- Real money only for real programs; simulated money only for the others (QA-053).
create function private.check_ledger_program() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
begin
  select program_type into v_type from public.programs where id = new.program_id;
  if tg_table_name in ('ledger_entries', 'payments') and v_type <> 'real' then
    raise exception 'synthetic, internal-test and draft programs never touch real money'
      using errcode = 'P0001', hint = 'QA-053';
  end if;
  if tg_table_name = 'simulation_ledger_entries' and v_type = 'real' then
    raise exception 'real programs use the real ledger' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.assignments a where a.id = new.assignment_id
                  and a.program_id = new.program_id) then
    raise exception 'assignment belongs to another program' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger ledger_entries_program before insert on public.ledger_entries
  for each row execute function private.check_ledger_program();
create trigger simulation_ledger_entries_program before insert on public.simulation_ledger_entries
  for each row execute function private.check_ledger_program();
create trigger payments_program before insert on public.payments
  for each row execute function private.check_ledger_program();

-- Earnings ceiling: total earned on an assignment never exceeds its contract value.
create function private.check_earning_ceiling() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_cap bigint;
begin
  if new.kind <> 'earned' then
    return new;
  end if;
  execute format('select coalesce(sum(amount_minor), 0) from public.%I where assignment_id = $1 and kind = ''earned''',
                 tg_table_name) into v_total using new.assignment_id;
  select contract_value_minor into v_cap from public.assignments where id = new.assignment_id;
  if v_total + new.amount_minor > v_cap then
    raise exception 'earnings would exceed the contract value' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger ledger_entries_ceiling before insert on public.ledger_entries
  for each row execute function private.check_earning_ceiling();
create trigger simulation_ledger_entries_ceiling before insert on public.simulation_ledger_entries
  for each row execute function private.check_earning_ceiling();

create trigger ledger_entries_append_only before update or delete on public.ledger_entries
  for each row execute function private.refuse_change();
create trigger simulation_ledger_entries_append_only before update or delete on public.simulation_ledger_entries
  for each row execute function private.refuse_change();
create trigger payments_append_only before update or delete on public.payments
  for each row execute function private.refuse_change();

-- A verified (or incomplete) run earns its locked rate, whatever its outcome (QA-005). Synthetic
-- programs write to the simulation ledger only (QA-053). Per-run terms make it payable at once;
-- completion terms wait for the whole assignment (M11).
create or replace function private.record_earning(p_run uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_type public.program_type;
  v_org uuid;
  v_table text;
begin
  select * into r from public.runs where id = p_run;
  if r.committed_at is null or r.quality_status not in ('verified', 'incomplete') then
    return;
  end if;
  select program_type into v_type from public.programs where id = r.program_id;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  v_table := case when v_type = 'real' then 'ledger_entries' else 'simulation_ledger_entries' end;
  -- Partial-data terms for Incomplete runs arrive with M11; M3 records full-rate verified runs.
  if r.quality_status <> 'verified' then
    return;
  end if;
  execute format(
    'insert into public.%I (program_id, assignment_id, organization_id, run_id, kind, amount_minor, currency, idempotency_key, created_by)
     values ($1, $2, $3, $4, ''earned'', $5, $6, $7, auth.uid()) on conflict (idempotency_key) do nothing', v_table)
    using r.program_id, r.assignment_id, v_org, r.id, r.rate_minor, r.currency, 'earned:' || r.id::text;
  if r.payment_terms = 'per_verified_run' then
    execute format(
      'insert into public.%I (program_id, assignment_id, organization_id, run_id, kind, amount_minor, currency, idempotency_key, created_by)
       values ($1, $2, $3, $4, ''payable'', $5, $6, $7, auth.uid()) on conflict (idempotency_key) do nothing', v_table)
      using r.program_id, r.assignment_id, v_org, r.id, r.rate_minor, r.currency, 'payable:' || r.id::text;
  elsif not exists (select 1 from public.runs x where x.assignment_id = r.assignment_id
                     and x.quality_status not in ('verified', 'incomplete', 'invalid')) then
    -- At completion: once every run of the assignment is settled, the earned total is payable.
    execute format(
      'insert into public.%1$I (program_id, assignment_id, organization_id, kind, amount_minor, currency, idempotency_key, created_by)
       select $1, $2, $3, ''payable'', sum(amount_minor), $4, $5, auth.uid() from public.%1$I
        where assignment_id = $2 and kind = ''earned''
       on conflict (idempotency_key) do nothing', v_table)
      using r.program_id, r.assignment_id, v_org, r.currency, 'payable:assignment:' || r.assignment_id::text;
  end if;
end;
$$;

-- Payment approval API. Synthetic programs have no payment actions: refused here and by the
-- payments table's constraint (QA-053). Real payment approval is built in M11.
create function public.approve_payment(p_assignment uuid, p_idempotency_key text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
begin
  if not (private.is_datafield_role('payment_approver') and private.has_mfa()) then
    raise exception 'only payment approvers with two-step sign-in approve payments'
      using errcode = 'insufficient_privilege';
  end if;
  select p.program_type into v_type from public.assignments a join public.programs p on p.id = a.program_id
   where a.id = p_assignment;
  if v_type is null then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
  if v_type <> 'real' then
    raise exception 'payments don''t exist for synthetic, internal-test or draft programs'
      using errcode = 'P0001', hint = 'QA-053';
  end if;
  raise exception 'payment approval is not available yet (M11)' using errcode = 'feature_not_supported';
end;
$$;

-- Real earnings by organisation, for financial reporting. Built on the real ledger only, so
-- synthetic records can't appear and no setting can include them (QA-059).
create view public.earnings_by_organization with (security_invoker = true) as
  select organization_id, currency, sum(amount_minor) filter (where kind = 'earned') as earned_minor,
         sum(amount_minor) filter (where kind = 'payable') as payable_minor
    from public.ledger_entries
   group by organization_id, currency;

-- ---------------------------------------------------------------------------
-- Dataset releases
-- ---------------------------------------------------------------------------
create type public.release_kind as enum ('synthetic_demo', 'commercial');
create type public.release_status as enum
  ('draft', 'building', 'built', 'released', 'superseded', 'withdrawn', 'recalled');

create table public.dataset_releases (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  version text not null check (version ~ '^[0-9]+\.[0-9]+$'),
  release_kind public.release_kind not null,
  status public.release_status not null default 'draft',
  include_partial boolean not null default false,
  generator_version text not null,
  rules_version text not null,
  -- Stable codes instead of manufacturer names, e.g. {"<org id>": "MFR-001"}.
  manufacturer_codes jsonb not null default '{}',
  manifest jsonb,
  manifest_sha256 text check (manifest_sha256 is null or manifest_sha256 ~ '^[0-9a-f]{64}$'),
  storage_prefix text,
  -- Build time lives here only, never inside the data files (QA-056).
  built_at timestamptz,
  released_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (program_id, version),
  check (status not in ('built', 'released') or (manifest is not null and manifest_sha256 is not null))
);

create table public.release_items (
  release_id uuid not null references public.dataset_releases (id) on delete restrict,
  run_id uuid not null references public.runs (id) on delete restrict,
  included boolean not null,
  reason text not null,
  -- The exact source revision the release pinned (QA-036).
  source_revision integer not null,
  quality_status public.data_quality not null,
  outcome public.run_outcome,
  primary key (release_id, run_id)
);

-- Synthetic programs only in synthetic releases; commercial releases only from real programs.
create function private.check_release_program() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
begin
  select program_type into v_type from public.programs where id = new.program_id;
  if new.release_kind = 'commercial' and v_type <> 'real' then
    raise exception 'drafts, synthetic demos and internal tests never enter a commercial release'
      using errcode = 'P0001';
  end if;
  if v_type = 'synthetic' and new.release_kind <> 'synthetic_demo' then
    raise exception 'synthetic data is released only as a synthetic demo' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.status in ('released', 'superseded', 'withdrawn', 'recalled') and (
       new.manifest is distinct from old.manifest or new.manifest_sha256 is distinct from old.manifest_sha256
       or new.version is distinct from old.version or new.storage_prefix is distinct from old.storage_prefix
       or new.generator_version is distinct from old.generator_version
       or new.status not in ('released', 'superseded', 'withdrawn', 'recalled')) then
    raise exception 'a released dataset is locked; build a new version' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger dataset_releases_program before insert or update on public.dataset_releases
  for each row execute function private.check_release_program();
create trigger dataset_releases_no_delete before delete on public.dataset_releases
  for each row execute function private.refuse_change();
create trigger release_items_append_only before update or delete on public.release_items
  for each row execute function private.refuse_change();
create trigger audit_dataset_releases after insert or update on public.dataset_releases
  for each row execute function private.audit_row_change();

-- Create a release: pin every run of the program with its inclusion decision and reason, then
-- queue the build. Verified runs are always in, whatever their outcome (QA-005); Incomplete only
-- under the partial-data policy; Invalid never (listed with the reason).
create function public.create_release(p_program uuid, p_version text, p_include_partial boolean,
  p_generator_version text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.program_type;
  v_id uuid;
  v_codes jsonb;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers build releases' using errcode = 'insufficient_privilege';
  end if;
  select program_type into v_type from public.programs where id = p_program;
  if v_type is null then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
  -- Manufacturer codes are stable per organisation (MFR-001, MFR-002... by first assignment).
  select coalesce(jsonb_object_agg(organization_id, 'MFR-' || lpad(n::text, 3, '0')), '{}') into v_codes
    from (select organization_id, row_number() over (order by created_at, organization_id) as n
            from public.assignments where program_id = p_program) x;
  insert into public.dataset_releases (program_id, version, release_kind, status, include_partial,
    generator_version, rules_version, manufacturer_codes, created_by)
  values (p_program, p_version, case when v_type = 'real' then 'commercial' else 'synthetic_demo' end::public.release_kind,
    'building', coalesce(p_include_partial, false), p_generator_version, 'anonymise/v1', v_codes, auth.uid())
  returning id into v_id;
  insert into public.release_items (release_id, run_id, included, reason, source_revision, quality_status, outcome)
  select v_id, r.id,
         r.quality_status = 'verified' or (r.quality_status = 'incomplete' and coalesce(p_include_partial, false)),
         case r.quality_status
           when 'verified' then 'verified'
           when 'incomplete' then case when coalesce(p_include_partial, false)
                                       then 'incomplete, included as partial'
                                       else 'incomplete, excluded by the partial-data policy' end
           when 'invalid' then 'invalid: excluded'
           else 'not verified yet' end,
         r.revision, r.quality_status, r.outcome
    from public.runs r where r.program_id = p_program;
  perform public.enqueue_job('release.build', 'release.build:' || v_id::text,
                             jsonb_build_object('release_id', v_id));
  return v_id;
end;
$$;

-- Worker only: record the built manifest.
create function public.record_release_build(p_release uuid, p_manifest jsonb, p_manifest_sha256 text,
  p_storage_prefix text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.dataset_releases
     set status = 'built', manifest = p_manifest, manifest_sha256 = lower(p_manifest_sha256),
         storage_prefix = p_storage_prefix, built_at = now()
   where id = p_release and status in ('building', 'built');
  if not found then
    raise exception 'release is not being built' using errcode = 'P0001';
  end if;
end;
$$;

-- Lock a built release.
create function public.publish_release(p_release uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers release datasets' using errcode = 'insufficient_privilege';
  end if;
  update public.dataset_releases set status = 'released', released_at = now()
   where id = p_release and status = 'built';
  if not found then
    raise exception 'only a built release can be released' using errcode = 'P0001';
  end if;
  return now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.ledger_entries enable row level security;
alter table public.simulation_ledger_entries enable row level security;
alter table public.payments enable row level security;
alter table public.dataset_releases enable row level security;
alter table public.release_items enable row level security;

revoke all on public.ledger_entries, public.simulation_ledger_entries, public.payments,
  public.dataset_releases, public.release_items, public.earnings_by_organization from anon, authenticated;
grant select on public.ledger_entries, public.simulation_ledger_entries, public.payments,
  public.dataset_releases, public.release_items, public.earnings_by_organization to authenticated;

-- Money: Datafield staff, and the company owner of the organisation it belongs to.
create policy ledger_entries_select on public.ledger_entries for select to authenticated
  using (private.is_datafield_staff() or private.has_role(organization_id, 'company_owner'));
create policy simulation_ledger_entries_select on public.simulation_ledger_entries for select to authenticated
  using (private.is_datafield_staff() or private.has_role(organization_id, 'company_owner'));
create policy payments_select on public.payments for select to authenticated
  using (private.is_datafield_staff());
-- Releases are internal: Datafield staff only.
create policy dataset_releases_select on public.dataset_releases for select to authenticated
  using (private.is_datafield_staff());
create policy release_items_select on public.release_items for select to authenticated
  using (private.is_datafield_staff());

revoke all on function private.check_ledger_program(), private.check_earning_ceiling(),
  public.approve_payment(uuid, text), private.check_release_program(),
  public.create_release(uuid, text, boolean, text),
  public.record_release_build(uuid, jsonb, text, text), public.publish_release(uuid) from public;
grant execute on function public.approve_payment(uuid, text),
  public.create_release(uuid, text, boolean, text), public.publish_release(uuid) to authenticated;
grant execute on function public.record_release_build(uuid, jsonb, text, text) to service_role;
