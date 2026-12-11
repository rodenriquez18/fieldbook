-- M3.2 Manufacturer qualification, agreements and assignments (minimal, on the real schema).
-- Spec: "Manufacturer qualification"; "Agreements and contracts"; "Payments" > rates locked per
-- run; "Data model" > Contract and Manufacturers. QA-051, QA-052 (constraints), QA-002.
--
-- * Hard blockers have no override path: a hard-blocker item can never be "escalated", and a
--   qualification can't pass while any hard blocker is open (QA-051).
-- * A conditional item can be escalated only with a reason and a second approver (QA-052).
-- * Agreements carry structured payment terms. Once accepted, an agreement version is locked;
--   changes are a new version (spec: amendments).
-- * Manufacturers see only their own qualification, agreements and assignments, and only the
--   programs and published protocol versions they are assigned to. They never see confidential
--   tables (QA-002) or other companies' rates.

create type public.qualification_status as enum ('in_progress', 'passed', 'failed');
create type public.qualification_item_kind as enum ('hard_blocker', 'conditional');
create type public.qualification_item_status as enum ('open', 'passed', 'escalated', 'failed');
create type public.payment_terms as enum ('at_completion', 'per_verified_run');

create table public.program_qualifications (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  status public.qualification_status not null default 'in_progress',
  decided_at timestamptz,
  decided_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (program_id, organization_id),
  check ((status = 'in_progress') = (decided_at is null))
);

create table public.qualification_items (
  id uuid primary key default gen_random_uuid(),
  qualification_id uuid not null references public.program_qualifications (id) on delete cascade,
  label text not null check (length(btrim(label)) > 0),
  kind public.qualification_item_kind not null,
  status public.qualification_item_status not null default 'open',
  note text not null default '',
  escalation_reason text,
  escalated_by uuid references public.profiles (id) on delete set null,
  second_approver uuid references public.profiles (id) on delete set null,
  -- QA-051: hard blockers are never overridden.
  check (kind <> 'hard_blocker' or status <> 'escalated'),
  -- QA-052: an escalation names a reason and two different people.
  check (status <> 'escalated' or (
    length(btrim(coalesce(escalation_reason, ''))) > 0
    and escalated_by is not null and second_approver is not null
    and escalated_by <> second_approver))
);

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  version integer not null check (version > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- Integer minor units (spec: Currency and precision).
  rate_per_run_minor bigint not null check (rate_per_run_minor >= 0),
  payment_terms public.payment_terms not null default 'at_completion',
  partial_data_terms text not null default 'pro_rata',
  rounding_rule text not null default 'half_even/v1',
  permitted_uses text[] not null default '{}',
  terms_text text not null default '',
  created_at timestamptz not null default now(),
  unique (program_id, organization_id, version)
);

create table public.agreement_acceptances (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null unique references public.agreements (id) on delete restrict,
  accepted_by uuid not null references public.profiles (id) on delete restrict,
  accepted_at timestamptz not null default now()
);

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  protocol_version_id uuid not null references public.protocol_versions (id) on delete restrict,
  qualification_id uuid not null references public.program_qualifications (id) on delete restrict,
  -- Earnings can never exceed this (spec: database-level guarantees).
  contract_value_minor bigint not null check (contract_value_minor >= 0),
  created_at timestamptz not null default now(),
  unique (program_id, organization_id)
);

create index qualification_items_qualification on public.qualification_items (qualification_id);
create index agreements_org on public.agreements (organization_id);
create index assignments_org on public.assignments (organization_id);

-- ---------------------------------------------------------------------------
-- Integrity
-- ---------------------------------------------------------------------------

-- A qualification passes only when every hard blocker passed and every conditional item passed or
-- was escalated (QA-051, QA-052).
create function private.check_qualification_pass() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'passed' and exists (
    select 1 from public.qualification_items qi
    where qi.qualification_id = new.id
      and not (qi.status = 'passed' or (qi.kind = 'conditional' and qi.status = 'escalated'))
  ) then
    raise exception 'qualification can''t pass while items are open or failed'
      using errcode = 'P0001', hint = 'QA-051';
  end if;
  return new;
end;
$$;
create trigger program_qualifications_pass before insert or update on public.program_qualifications
  for each row execute function private.check_qualification_pass();

-- Reopening an item of a passed qualification reopens the qualification (re-qualification).
create function private.reopen_qualification() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (new.status = 'passed' or (new.kind = 'conditional' and new.status = 'escalated')) then
    update public.program_qualifications
       set status = 'in_progress', decided_at = null, decided_by = null
     where id = new.qualification_id and status = 'passed';
  end if;
  return null;
end;
$$;
create trigger qualification_items_reopen after insert or update on public.qualification_items
  for each row execute function private.reopen_qualification();

-- An accepted agreement version is locked; changes are a new version.
create function private.refuse_accepted_agreement_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.agreement_acceptances where agreement_id = old.id) then
    raise exception 'agreement version % was accepted and is locked; create a new version', old.version
      using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger agreements_locked before update or delete on public.agreements
  for each row execute function private.refuse_accepted_agreement_change();

-- Acceptances are permanent records.
create function private.refuse_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'P0001';
end;
$$;
create trigger agreement_acceptances_append_only before update or delete on public.agreement_acceptances
  for each row execute function private.refuse_change();

-- The company owner accepts an agreement (clickwrap; spec: Agreements and contracts).
create function public.accept_agreement(p_agreement uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_at timestamptz;
begin
  select organization_id into v_org from public.agreements where id = p_agreement;
  if v_org is null or not private.has_role(v_org, 'company_owner') then
    raise exception 'only the company owner can accept this agreement'
      using errcode = 'insufficient_privilege';
  end if;
  insert into public.agreement_acceptances (agreement_id, accepted_by)
  values (p_agreement, auth.uid())
  on conflict (agreement_id) do nothing;
  select accepted_at into v_at from public.agreement_acceptances where agreement_id = p_agreement;
  return v_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access helpers for manufacturers
-- ---------------------------------------------------------------------------
create function private.is_assigned_to(p_program uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.assignments a
    where a.program_id = p_program and private.is_member_of(a.organization_id)
  );
$$;

-- Staff, or a manufacturer assigned to the program reading a published version.
create function private.can_read_protocol(p_version uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select private.is_datafield_staff() or exists (
    select 1 from public.protocol_versions pv
    where pv.id = p_version and pv.status = 'published' and private.is_assigned_to(pv.program_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create trigger audit_program_qualifications after insert or update or delete on public.program_qualifications
  for each row execute function private.audit_row_change();
create trigger audit_qualification_items after insert or update or delete on public.qualification_items
  for each row execute function private.audit_row_change();
create trigger audit_agreements after insert or update or delete on public.agreements
  for each row execute function private.audit_row_change();
create trigger audit_agreement_acceptances after insert on public.agreement_acceptances
  for each row execute function private.audit_row_change();
create trigger audit_assignments after insert or update or delete on public.assignments
  for each row execute function private.audit_row_change();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.program_qualifications enable row level security;
alter table public.qualification_items enable row level security;
alter table public.agreements enable row level security;
alter table public.agreement_acceptances enable row level security;
alter table public.assignments enable row level security;

revoke all on public.program_qualifications, public.qualification_items, public.agreements,
  public.agreement_acceptances, public.assignments from anon, authenticated;
grant select, insert, update on public.program_qualifications, public.qualification_items,
  public.agreements, public.assignments to authenticated;
grant select on public.agreement_acceptances to authenticated;

revoke all on function private.check_qualification_pass(), private.reopen_qualification(),
  private.refuse_accepted_agreement_change(), private.refuse_change(),
  public.accept_agreement(uuid), private.is_assigned_to(uuid), private.can_read_protocol(uuid)
  from public;
grant execute on function private.is_assigned_to(uuid), private.can_read_protocol(uuid)
  to authenticated, service_role;
grant execute on function public.accept_agreement(uuid) to authenticated;

-- Staff read everything here; designers and admins write. Manufacturers read their own org's rows.
create policy program_qualifications_select on public.program_qualifications for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy program_qualifications_insert on public.program_qualifications for insert to authenticated
  with check (private.is_designer());
create policy program_qualifications_update on public.program_qualifications for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy qualification_items_select on public.qualification_items for select to authenticated
  using (exists (select 1 from public.program_qualifications q where q.id = qualification_id
                 and (private.is_datafield_staff() or private.is_member_of(q.organization_id))));
create policy qualification_items_insert on public.qualification_items for insert to authenticated
  with check (private.is_designer());
create policy qualification_items_update on public.qualification_items for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy agreements_select on public.agreements for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy agreements_insert on public.agreements for insert to authenticated
  with check (private.is_designer());
create policy agreements_update on public.agreements for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

create policy agreement_acceptances_select on public.agreement_acceptances for select to authenticated
  using (exists (select 1 from public.agreements ag where ag.id = agreement_id
                 and (private.is_datafield_staff() or private.is_member_of(ag.organization_id))));

create policy assignments_select on public.assignments for select to authenticated
  using (private.is_datafield_staff() or private.is_member_of(organization_id));
create policy assignments_insert on public.assignments for insert to authenticated
  with check (private.is_designer());
create policy assignments_update on public.assignments for update to authenticated
  using (private.is_designer()) with check (private.is_designer());

-- Manufacturers read the programs and published protocol versions they're assigned to.
-- program_confidential and model_predictions keep their staff-only policies (QA-002).
create policy programs_select_assigned on public.programs for select to authenticated
  using (private.is_assigned_to(id));
create policy protocol_versions_select_assigned on public.protocol_versions for select to authenticated
  using (status = 'published' and private.is_assigned_to(program_id));
create policy variables_select_assigned on public.variables for select to authenticated
  using (private.can_read_protocol(protocol_version_id));
create policy design_conditions_select_assigned on public.design_conditions for select to authenticated
  using (private.can_read_protocol(protocol_version_id));
create policy sample_groups_select_assigned on public.sample_groups for select to authenticated
  using (private.can_read_protocol(protocol_version_id));
create policy observation_templates_select_assigned on public.observation_templates for select to authenticated
  using (private.can_read_protocol(protocol_version_id));
