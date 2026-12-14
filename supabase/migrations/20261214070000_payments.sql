-- M11 Payments (spec: Payments; Notifications and payment workflow; Roles > Earnings visibility).
-- Fieldbook tracks money; it never moves it.
--   * Earnings visibility (QA-030): only company owners see contract values and earnings, unless the
--     owner switches it on for the company's other members. Rates and contract values are no longer
--     readable column by column; they come through functions that apply this rule.
--   * Ledger: earned -> payable -> approved -> released -> confirmed. A deposit is payable once the
--     agreement is accepted and is offset against later payable amounts; a deposit larger than the
--     final earnings leaves a balance owed (QA-027, QA-040). Incomplete runs earn pro rata by verified
--     observations (rounded once, half to even). Verified safety aborts earn the full rate (QA-026).
--   * Paid data later invalidated: its earning is voided and, where more was paid than is now due, a
--     reconciliation item is opened: offset against future payments or a repayment request (QA-017).
--   * Payments: approved by a payment approver with two-step sign-in who reviewed none of the runs;
--     above the admin's threshold (or when none is set) a second approver is needed. One payment per
--     idempotency key (QA-016) and one approval at a time per assignment. An agreement that requires an
--     invoice blocks approval until one is uploaded (QA-069). Only finance releases, with proof of
--     transfer and the bank reference (QA-066); duplicate references are refused unless marked as one
--     transfer split across payments. The manufacturer is told in the app and by email and confirms
--     receipt or disputes it (QA-067). Reversals return the payment to Approved; a different confirmed
--     amount opens a variance item.
--   * Synthetic programs never touch real money (QA-053): unchanged, and every function here refuses them.

-- ---------------------------------------------------------------------------
-- Earnings visibility (QA-030)
-- ---------------------------------------------------------------------------
alter table public.organizations add column earnings_visible_to_members boolean not null default false;

create function private.can_see_earnings(p_org uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_datafield_staff()
      or private.has_role(p_org, 'company_owner')
      or (private.is_member_of(p_org)
          and coalesce((select earnings_visible_to_members from public.organizations where id = p_org), false));
$$;

create function public.set_earnings_visibility(p_org uuid, p_visible boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_org, 'company_owner') then
    raise exception 'only the company owner decides who sees earnings' using errcode = 'insufficient_privilege';
  end if;
  update public.organizations set earnings_visible_to_members = coalesce(p_visible, false) where id = p_org;
end;
$$;

-- Rates and contract values are no longer readable column by column.
revoke select on public.runs from authenticated;
grant select (id, program_id, protocol_version_id, design_condition_id, assignment_id, run_number, code, stage,
  quality_status, expert_status, outcome, proposed_outcome, committed_at, committed_by, produced_at,
  production_logged_by, production_received_at, production_request_id, revision, created_at, agreement_id,
  terms_version, payment_terms, assigned_to, currency)
  on public.runs to authenticated;
revoke select on public.assignments from authenticated;
grant select (id, program_id, organization_id, protocol_version_id, qualification_id, created_at)
  on public.assignments to authenticated;

-- Agreements carry the rates in their text: visible to Datafield and to members who may see earnings.
drop policy agreements_select on public.agreements;
create policy agreements_select on public.agreements for select to authenticated
  using (private.is_datafield_staff() or private.can_see_earnings(organization_id));
drop policy agreement_acceptances_select on public.agreement_acceptances;
create policy agreement_acceptances_select on public.agreement_acceptances for select to authenticated
  using (exists (select 1 from public.agreements ag where ag.id = agreement_id
                 and private.can_see_earnings(ag.organization_id)));
drop policy run_terms_changes_select on public.run_terms_changes;
create policy run_terms_changes_select on public.run_terms_changes for select to authenticated
  using (private.can_see_earnings(private.run_org(run_id)));
drop policy ledger_entries_select on public.ledger_entries;
create policy ledger_entries_select on public.ledger_entries for select to authenticated
  using (private.can_see_earnings(organization_id));
drop policy simulation_ledger_entries_select on public.simulation_ledger_entries;
create policy simulation_ledger_entries_select on public.simulation_ledger_entries for select to authenticated
  using (private.can_see_earnings(organization_id));

-- A run's locked rate, for those who may see it (null otherwise).
create function public.run_rate(p_run uuid) returns table (rate_minor bigint, currency text, terms_version integer)
language sql
stable
security definer
set search_path = ''
as $$
  select r.rate_minor, r.currency, r.terms_version from public.runs r
   where r.id = p_run and private.can_read_run(r.id) and private.can_see_earnings(private.run_org(r.id));
$$;

-- An assignment's runs with their rates and its contract value, for those who may see them.
create function public.assignment_money(p_assignment uuid)
returns table (run_id uuid, run_code text, rate_minor bigint, currency text, terms_version integer,
               contract_value_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.code, r.rate_minor, r.currency, r.terms_version, a.contract_value_minor
    from public.assignments a left join public.runs r on r.assignment_id = a.id
   where a.id = p_assignment and private.can_see_earnings(a.organization_id)
   order by r.run_number;
$$;

-- ---------------------------------------------------------------------------
-- Settings, invoices in agreements, rounding
-- ---------------------------------------------------------------------------
create table public.payment_settings (
  currency text primary key check (currency ~ '^[A-Z]{3}$'),
  second_approval_threshold_minor bigint not null check (second_approval_threshold_minor >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger audit_payment_settings after insert or update on public.payment_settings
  for each row execute function private.audit_row_change();

create function public.set_second_approval_threshold(p_currency text, p_threshold_minor bigint) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_admin() then
    raise exception 'only Datafield admins set the second-approval threshold' using errcode = 'insufficient_privilege';
  end if;
  insert into public.payment_settings (currency, second_approval_threshold_minor, updated_by)
  values (upper(btrim(p_currency)), p_threshold_minor, auth.uid())
  on conflict (currency) do update set second_approval_threshold_minor = excluded.second_approval_threshold_minor,
    updated_by = excluded.updated_by, updated_at = now();
end;
$$;

alter table public.agreements add column invoice_required boolean not null default false;

-- Round half to even, once, at the final amount (spec: Financial edge cases > Rounding).
create function private.round_half_even(p numeric) returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when abs(p - trunc(p)) = 0.5 then (2 * round(p / 2))::bigint else round(p)::bigint end;
$$;

-- ---------------------------------------------------------------------------
-- Ledger: earnings, deposits, offsets and voids
-- ---------------------------------------------------------------------------
create function private.ledger_table(p_program uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when program_type = 'real' then 'ledger_entries' else 'simulation_ledger_entries' end
    from public.programs where id = p_program;
$$;

create function private.ledger_insert(p_table text, p_program uuid, p_assignment uuid, p_org uuid, p_run uuid,
  p_kind public.ledger_kind, p_amount bigint, p_currency text, p_key text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  execute format(
    'insert into public.%I (program_id, assignment_id, organization_id, run_id, kind, amount_minor, currency, idempotency_key, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, auth.uid()) on conflict (idempotency_key) do nothing', p_table)
    using p_program, p_assignment, p_org, p_run, p_kind, p_amount, p_currency, p_key;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

create function private.ledger_sum(p_table text, p_assignment uuid, p_kinds public.ledger_kind[], p_key_like text default '%')
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v bigint;
begin
  execute format('select coalesce(sum(amount_minor), 0) from public.%I where assignment_id = $1 and kind = any ($2) and idempotency_key like $3', p_table)
    into v using p_assignment, p_kinds, p_key_like;
  return v;
end;
$$;

-- The deposit still to be offset against payable amounts.
create function private.deposit_remaining(p_table text, p_assignment uuid) returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select private.ledger_sum(p_table, p_assignment, array['payable']::public.ledger_kind[], 'payable:deposit:%')
       + private.ledger_sum(p_table, p_assignment, array['payable']::public.ledger_kind[], 'offset:%');
$$;

-- Earnings may not exceed the contract value: earned amounts less voided earnings.
create or replace function private.check_earning_ceiling() returns trigger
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
  execute format('select coalesce(sum(amount_minor), 0) from public.%I where assignment_id = $1
                    and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))',
                 tg_table_name) into v_total using new.assignment_id;
  select contract_value_minor into v_cap from public.assignments where id = new.assignment_id;
  if v_total + new.amount_minor > v_cap then
    raise exception 'earnings would exceed the contract value' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- The deposit becomes payable once the agreement is accepted.
create function private.record_deposit(p_program uuid, p_org uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ag public.agreements;
  v_assignment uuid;
begin
  ag := private.accepted_agreement(p_program, p_org);
  select id into v_assignment from public.assignments where program_id = p_program and organization_id = p_org;
  if ag.id is null or v_assignment is null or ag.deposit_minor <= 0 then
    return;
  end if;
  perform private.ledger_insert(private.ledger_table(p_program), p_program, v_assignment, p_org, null, 'payable',
    ag.deposit_minor, ag.currency, 'payable:deposit:' || v_assignment::text);
end;
$$;

create or replace function private.record_assignment_earnings(p_program uuid, p_org uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid;
begin
  if not private.amendment_pending(p_program, p_org) then
    perform private.record_deposit(p_program, p_org);
  end if;
  for v in select r.id from public.runs r join public.assignments a on a.id = r.assignment_id
            where a.program_id = p_program and a.organization_id = p_org
              and r.committed_at is not null and r.quality_status in ('verified', 'incomplete')
            order by r.run_number loop
    perform private.record_earning(v);
  end loop;
end;
$$;

-- A verified run earns its locked rate whatever the outcome (QA-005), safety aborts included
-- (QA-026); an Incomplete run earns pro rata by verified observations. Per-run terms make it payable
-- at once; completion terms make the whole assignment payable once every run is settled. Payable
-- amounts are offset against the deposit; at completion the whole remaining deposit is offset, so a
-- deposit above the final earnings leaves a balance owed (QA-040).
create or replace function private.record_earning(p_run uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_org uuid;
  v_table text;
  v_amount bigint;
  v_done integer;
  v_total integer;
  v_terms text;
  v_n integer;
  v_net bigint;
  v_payable bigint;
  v_offset bigint;
begin
  select * into r from public.runs where id = p_run;
  if r.committed_at is null or r.quality_status not in ('verified', 'incomplete') then
    return;
  end if;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  if private.amendment_pending(r.program_id, v_org) then
    return;
  end if;
  v_table := private.ledger_table(r.program_id);
  -- Already earning (not voided since)?
  execute format('select coalesce(sum(amount_minor), 0), count(*) filter (where kind = ''earned'') from public.%I
                   where run_id = $1 and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))', v_table)
    into v_net, v_n using r.id;
  if v_net > 0 then
    return;
  end if;
  if r.quality_status = 'verified' then
    v_amount := r.rate_minor;
  else
    select partial_data_terms into v_terms from public.agreements where id = r.agreement_id;
    select count(*) filter (where o.status = 'verified'), count(*) filter (where o.status <> 'not_applicable')
      into v_done, v_total
      from public.observations o where o.run_id = r.id and o.kind = 'scheduled';
    v_amount := case when coalesce(v_terms, 'pro_rata') in ('pro_rata', 'pro rata') and v_total > 0
                     then private.round_half_even(r.rate_minor::numeric * v_done / v_total) else 0 end;
  end if;
  if v_amount <= 0 then
    return;
  end if;
  perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'earned', v_amount, r.currency,
    'earned:' || r.id::text || case when v_n = 0 then '' else ':' || v_n::text end);

  if r.payment_terms = 'per_verified_run' then
    if private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', v_amount, r.currency,
         'payable:' || r.id::text || case when v_n = 0 then '' else ':' || v_n::text end) then
      v_offset := least(v_amount, private.deposit_remaining(v_table, r.assignment_id));
      if v_offset > 0 then
        perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, r.id, 'payable', -v_offset, r.currency,
          'offset:' || r.id::text || ':' || v_n::text);
      end if;
    end if;
  elsif not exists (select 1 from public.runs x where x.assignment_id = r.assignment_id
                     and x.quality_status not in ('verified', 'incomplete', 'invalid')) then
    -- At completion: the earned total, less what was already made payable, less the whole remaining deposit.
    v_payable := private.ledger_sum(v_table, r.assignment_id, array['earned']::public.ledger_kind[])
               + private.ledger_sum(v_table, r.assignment_id, array['void']::public.ledger_kind[], 'void:earned:%')
               - (private.ledger_sum(v_table, r.assignment_id, array['payable', 'void']::public.ledger_kind[])
                  - private.ledger_sum(v_table, r.assignment_id, array['void']::public.ledger_kind[], 'void:earned:%')
                  - private.ledger_sum(v_table, r.assignment_id, array['payable']::public.ledger_kind[], 'payable:deposit:%')
                  - private.ledger_sum(v_table, r.assignment_id, array['payable']::public.ledger_kind[], 'offset:%'));
    if v_payable <> 0 then
      perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, null, 'payable', v_payable, r.currency,
        'payable:assignment:' || r.assignment_id::text || ':' || r.id::text || ':' || v_n::text);
    end if;
    v_offset := private.deposit_remaining(v_table, r.assignment_id);
    if v_offset > 0 then
      perform private.ledger_insert(v_table, r.program_id, r.assignment_id, v_org, null, 'payable', -v_offset, r.currency,
        'offset:completion:' || r.assignment_id::text || ':' || r.id::text || ':' || v_n::text);
    end if;
  end if;
  perform private.reconcile_assignment(r.assignment_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
create type public.payment_status as enum
  ('awaiting_second_approval', 'approved', 'released', 'confirmed', 'disputed');

drop trigger payments_append_only on public.payments;
alter table public.payments
  add column status public.payment_status not null default 'approved',
  add column second_approved_by uuid references public.profiles (id) on delete restrict,
  add column second_approved_at timestamptz,
  add column invoice_document_id uuid,
  add column proof_document_id uuid,
  add column bank_reference text,
  add column split_transfer boolean not null default false,
  add column released_by uuid references public.profiles (id) on delete restrict,
  add column released_at timestamptz,
  add column confirmed_by uuid references public.profiles (id) on delete restrict,
  add column confirmed_at timestamptz,
  add column confirmed_amount_minor bigint,
  add column dispute_reason text,
  add column updated_at timestamptz not null default now(),
  add constraint payments_second_approver check (second_approved_by is null or second_approved_by <> approved_by),
  add constraint payments_released check ((status in ('released', 'confirmed', 'disputed')) =
    (released_at is not null and proof_document_id is not null and length(btrim(coalesce(bank_reference, ''))) > 0));
create unique index payments_bank_reference on public.payments (lower(btrim(bank_reference)))
  where bank_reference is not null and not split_transfer;
-- The history of every change lives in the ledger and the audit log; nothing is deleted.
create trigger payments_no_delete before delete on public.payments
  for each row execute function private.refuse_change();
create trigger audit_payments after insert or update on public.payments
  for each row execute function private.audit_row_change();

-- Invoices (from the manufacturer) and proofs of transfer (from finance), in a private bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finance-documents', 'finance-documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create type public.payment_document_kind as enum ('invoice', 'proof_of_transfer');

create table public.payment_documents (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  payment_id uuid references public.payments (id) on delete restrict,
  kind public.payment_document_kind not null,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  received_at timestamptz,
  -- A wrong upload is voided with a reason and replaced; both stay (EC-62).
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz not null default now(),
  check ((voided_at is null) = (void_reason is null))
);
create index payment_documents_assignment on public.payment_documents (assignment_id);
create trigger payment_documents_no_delete before delete on public.payment_documents
  for each row execute function private.refuse_change();
create trigger audit_payment_documents after insert or update on public.payment_documents
  for each row execute function private.audit_row_change();
alter table public.payments
  add constraint payments_invoice_document foreign key (invoice_document_id) references public.payment_documents (id),
  add constraint payments_proof_document foreign key (proof_document_id) references public.payment_documents (id);

create function private.is_finance() returns boolean
language sql
stable
security definer
set search_path = ''
-- The spec requires two-step sign-in for admins and payment approvers; finance follows the app's rules.
as $$ select private.is_datafield_role('finance'); $$;

-- Register a document before uploading it; the upload goes to the returned path.
create function public.register_payment_document(p_assignment uuid, p_payment uuid, p_kind public.payment_document_kind,
  p_file_name text, p_mime_type text, p_byte_size bigint, p_sha256 text) returns table (id uuid, storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assignments;
  d public.payment_documents;
begin
  select * into a from public.assignments where assignments.id = p_assignment;
  if a.id is null then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
  if p_kind = 'invoice' and not private.has_role(a.organization_id, 'company_owner') then
    raise exception 'the company owner uploads invoices' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'proof_of_transfer' then
    if not private.is_finance() then
      raise exception 'only finance uploads proof of transfer' using errcode = 'insufficient_privilege', hint = 'QA-066';
    end if;
    if not exists (select 1 from public.payments p where p.id = p_payment and p.assignment_id = p_assignment) then
      raise exception 'payment not found' using errcode = 'no_data_found';
    end if;
  end if;
  insert into public.payment_documents (assignment_id, payment_id, kind, storage_path, file_name, mime_type, byte_size,
    sha256, uploaded_by)
  values (p_assignment, case when p_kind = 'proof_of_transfer' then p_payment end, p_kind,
    p_assignment::text || '/' || gen_random_uuid()::text, left(btrim(coalesce(p_file_name, 'document')), 200),
    p_mime_type, p_byte_size, lower(p_sha256), auth.uid())
  returning * into d;
  return query select d.id, d.storage_path;
end;
$$;

create function public.confirm_payment_document(p_document uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.payment_documents;
  v_size bigint;
begin
  select * into d from public.payment_documents where id = p_document for update;
  if not found or d.uploaded_by <> auth.uid() then
    raise exception 'document not found' using errcode = 'no_data_found';
  end if;
  if d.received_at is not null then
    return d.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'finance-documents' and o.name = d.storage_path;
  if v_size is null or v_size <> d.byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.payment_documents set received_at = now() where id = p_document;
  return now();
end;
$$;

create function public.void_payment_document(p_document uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.payment_documents;
begin
  select * into d from public.payment_documents where id = p_document for update;
  if not found or d.uploaded_by <> auth.uid() then
    raise exception 'document not found' using errcode = 'no_data_found';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.payments p where p.proof_document_id = p_document or p.invoice_document_id = p_document) then
    raise exception 'this document is part of a recorded payment; reverse the payment first' using errcode = 'P0001';
  end if;
  update public.payment_documents set voided_at = now(), void_reason = btrim(p_reason) where id = p_document;
end;
$$;

-- What is payable and not yet in a payment (negative: paid more than is due).
create function public.assignment_outstanding(p_assignment uuid) returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select private.ledger_sum('ledger_entries', p_assignment, array['payable', 'void']::public.ledger_kind[])
       - private.ledger_sum('ledger_entries', p_assignment, array['void']::public.ledger_kind[], 'void:earned:%')
       - coalesce((select sum(amount_minor) from public.payments where assignment_id = p_assignment), 0);
$$;

create function private.require_approver(p_assignment uuid) returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.is_datafield_role('payment_approver') and private.has_mfa()) then
    raise exception 'only payment approvers with two-step sign-in approve payments'
      using errcode = 'insufficient_privilege', hint = 'QA-045';
  end if;
  if exists (select 1 from public.reviews rv join public.runs r on r.id = rv.run_id
              where r.assignment_id = p_assignment and rv.reviewer = auth.uid()) then
    raise exception 'you reviewed data in this assignment; another approver must approve its payment'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Approve what is payable now for one assignment (one approval at a time; one payment per key).
drop function public.approve_payment(uuid, text);
create function public.approve_payment(p_assignment uuid, p_idempotency_key text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assignments;
  v_type public.program_type;
  v_existing public.payments;
  ag public.agreements;
  v_amount bigint;
  v_invoice uuid;
  v_threshold bigint;
  v_id uuid;
begin
  perform private.require_approver(p_assignment);
  select p.program_type into v_type from public.assignments x join public.programs p on p.id = x.program_id
   where x.id = p_assignment;
  if v_type is null then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
  if v_type <> 'real' then
    raise exception 'payments don''t exist for synthetic, internal-test or draft programs' using errcode = 'P0001', hint = 'QA-053';
  end if;
  if length(btrim(coalesce(p_idempotency_key, ''))) < 8 then
    raise exception 'idempotency key required' using errcode = 'check_violation';
  end if;
  -- One approval at a time per assignment; a second click waiting on the lock finds the first payment.
  select * into a from public.assignments where id = p_assignment for update;
  select * into v_existing from public.payments where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.assignment_id <> p_assignment then
      raise exception 'idempotency key already used' using errcode = 'unique_violation';
    end if;
    return v_existing.id;
  end if;
  v_amount := public.assignment_outstanding(p_assignment);
  if v_amount <= 0 then
    raise exception 'nothing is payable for this assignment now' using errcode = 'P0001';
  end if;
  ag := private.accepted_agreement(a.program_id, a.organization_id);
  if ag.invoice_required then
    select d.id into v_invoice from public.payment_documents d
     where d.assignment_id = p_assignment and d.kind = 'invoice' and d.received_at is not null and d.voided_at is null
       and not exists (select 1 from public.payments p where p.invoice_document_id = d.id)
     order by d.received_at desc limit 1;
    if v_invoice is null then
      raise exception 'the agreement requires an invoice; wait for the manufacturer to upload it'
        using errcode = 'P0001', hint = 'QA-069';
    end if;
  end if;
  select second_approval_threshold_minor into v_threshold from public.payment_settings where currency = ag.currency;
  insert into public.payments (program_id, assignment_id, amount_minor, currency, idempotency_key, approved_by, status,
    invoice_document_id)
  values (a.program_id, p_assignment, v_amount, ag.currency, p_idempotency_key, auth.uid(),
    case when v_threshold is not null and v_amount <= v_threshold then 'approved' else 'awaiting_second_approval' end::public.payment_status,
    v_invoice)
  returning id into v_id;
  if v_threshold is not null and v_amount <= v_threshold then
    perform private.ledger_insert('ledger_entries', a.program_id, p_assignment, a.organization_id, null, 'approved',
      v_amount, ag.currency, 'approved:' || v_id::text);
  end if;
  return v_id;
end;
$$;

create function public.second_approve_payment(p_payment uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_org uuid;
begin
  select * into p from public.payments where id = p_payment for update;
  if not found then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;
  perform private.require_approver(p.assignment_id);
  if p.status <> 'awaiting_second_approval' then
    raise exception 'this payment doesn''t need a second approval' using errcode = 'P0001';
  end if;
  if p.approved_by = auth.uid() then
    raise exception 'a second approver, not the first, approves this payment' using errcode = 'insufficient_privilege';
  end if;
  update public.payments set status = 'approved', second_approved_by = auth.uid(), second_approved_at = now(),
         updated_at = now() where id = p_payment;
  select organization_id into v_org from public.assignments where id = p.assignment_id;
  perform private.ledger_insert('ledger_entries', p.program_id, p.assignment_id, v_org, null, 'approved',
    p.amount_minor, p.currency, 'approved:' || p.id::text);
end;
$$;

-- ---------------------------------------------------------------------------
-- Manufacturer notices (in the app; the worker also emails the company owners)
-- ---------------------------------------------------------------------------
create table public.org_notices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  kind text not null check (kind ~ '^[a-z_]+$'),
  payment_id uuid references public.payments (id) on delete restrict,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  read_by uuid references public.profiles (id) on delete set null
);
create index org_notices_org on public.org_notices (organization_id, created_at desc);

create function private.notice(p_org uuid, p_kind text, p_payment uuid, p_key text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.org_notices (organization_id, kind, payment_id) values (p_org, p_kind, p_payment)
  returning id into v_id;
  perform public.enqueue_job('notify.email', 'notify.email:' || p_key, jsonb_build_object('notice_id', v_id));
end;
$$;

-- Only finance releases a payment, with proof of transfer and the bank reference (QA-066).
create function public.release_payment(p_payment uuid, p_proof uuid, p_bank_reference text, p_split_transfer boolean default false)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_org uuid;
  v_n integer;
begin
  if not private.is_finance() then
    raise exception 'only finance marks a payment released'
      using errcode = 'insufficient_privilege', hint = 'QA-066';
  end if;
  select * into p from public.payments where id = p_payment for update;
  if not found then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;
  if p.status = 'released' and p.proof_document_id = p_proof then
    return p.released_at;
  end if;
  if p.status <> 'approved' then
    raise exception 'only an approved payment can be released' using errcode = 'P0001';
  end if;
  if auth.uid() in (p.approved_by, p.second_approved_by) then
    raise exception 'whoever approved a payment can''t release it' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_bank_reference, ''))) = 0 then
    raise exception 'enter the payment reference from the bank' using errcode = 'check_violation', hint = 'QA-066';
  end if;
  if not exists (select 1 from public.payment_documents d where d.id = p_proof and d.payment_id = p_payment
                    and d.kind = 'proof_of_transfer' and d.received_at is not null and d.voided_at is null) then
    raise exception 'upload the proof of transfer first' using errcode = 'check_violation', hint = 'QA-066';
  end if;
  begin
    update public.payments set status = 'released', proof_document_id = p_proof, bank_reference = btrim(p_bank_reference),
           split_transfer = coalesce(p_split_transfer, false), released_by = auth.uid(), released_at = now(),
           updated_at = now()
     where id = p_payment;
  exception when unique_violation then
    raise exception 'this bank reference is already on another payment; mark it as one transfer split across payments if so'
      using errcode = 'P0001';
  end;
  select organization_id into v_org from public.assignments where id = p.assignment_id;
  select count(*) into v_n from public.ledger_entries where idempotency_key like 'released:' || p.id::text || '%';
  perform private.ledger_insert('ledger_entries', p.program_id, p.assignment_id, v_org, null, 'released',
    p.amount_minor, p.currency, 'released:' || p.id::text || ':' || v_n::text);
  perform private.notice(v_org, 'payment_released', p.id, 'released:' || p.id::text || ':' || v_n::text);
  return now();
end;
$$;

-- The company owner confirms receipt (a different amount opens a variance item) or disputes it.
create function public.confirm_payment(p_payment uuid, p_amount_received_minor bigint) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_org uuid;
begin
  select * into p from public.payments where id = p_payment for update;
  select organization_id into v_org from public.assignments where id = p.assignment_id;
  if p.id is null or not private.has_role(v_org, 'company_owner') then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;
  if p.status not in ('released', 'disputed') then
    raise exception 'only a released payment can be confirmed' using errcode = 'P0001';
  end if;
  if p_amount_received_minor is null or p_amount_received_minor < 0 then
    raise exception 'enter the amount received' using errcode = 'check_violation';
  end if;
  update public.payments set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(),
         confirmed_amount_minor = p_amount_received_minor, updated_at = now() where id = p_payment;
  perform private.ledger_insert('ledger_entries', p.program_id, p.assignment_id, v_org, null, 'confirmed',
    p_amount_received_minor, p.currency, 'confirmed:' || p.id::text);
  if p_amount_received_minor <> p.amount_minor then
    insert into public.reconciliation_items (assignment_id, payment_id, kind, amount_minor, currency, detail)
    values (p.assignment_id, p.id, 'variance', p.amount_minor - p_amount_received_minor, p.currency,
            format('Approved %s, confirmed %s', p.amount_minor, p_amount_received_minor));
  end if;
end;
$$;

create function public.dispute_payment(p_payment uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_org uuid;
begin
  select * into p from public.payments where id = p_payment for update;
  select organization_id into v_org from public.assignments where id = p.assignment_id;
  if p.id is null or not private.has_role(v_org, 'company_owner') then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;
  if p.status <> 'released' then
    raise exception 'only a released payment can be disputed' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'say what is wrong (for example, the money has not arrived)' using errcode = 'check_violation';
  end if;
  update public.payments set status = 'disputed', dispute_reason = btrim(p_reason), updated_at = now() where id = p_payment;
end;
$$;

-- Finance records a bounced or reversed transfer: a reversal entry, and the payment is Approved again.
create function public.reverse_payment(p_payment uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
  v_org uuid;
  v_n integer;
begin
  if not private.is_finance() then
    raise exception 'only finance records a reversal' using errcode = 'insufficient_privilege';
  end if;
  select * into p from public.payments where id = p_payment for update;
  if not found then
    raise exception 'payment not found' using errcode = 'no_data_found';
  end if;
  if p.status not in ('released', 'disputed') then
    raise exception 'only a released or disputed payment can be reversed' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason' using errcode = 'check_violation';
  end if;
  select organization_id into v_org from public.assignments where id = p.assignment_id;
  select count(*) into v_n from public.ledger_entries where idempotency_key like 'reversal:' || p.id::text || '%';
  perform private.ledger_insert('ledger_entries', p.program_id, p.assignment_id, v_org, null, 'reversal',
    p.amount_minor, p.currency, 'reversal:' || p.id::text || ':' || v_n::text);
  update public.payments set status = 'approved', proof_document_id = null, bank_reference = null, released_by = null,
         released_at = null, dispute_reason = null, updated_at = now() where id = p_payment;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reconciliation (QA-017, QA-040)
-- ---------------------------------------------------------------------------
create type public.reconciliation_kind as enum ('overpaid', 'variance');
create type public.reconciliation_status as enum ('open', 'offset', 'repayment_requested', 'resolved');

create table public.reconciliation_items (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  payment_id uuid references public.payments (id) on delete restrict,
  kind public.reconciliation_kind not null,
  amount_minor bigint not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  detail text not null default '',
  status public.reconciliation_status not null default 'open',
  resolution_note text not null default '',
  resolved_by uuid references public.profiles (id) on delete restrict,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'open') = (resolved_at is null))
);
create unique index reconciliation_one_open_overpaid on public.reconciliation_items (assignment_id)
  where kind = 'overpaid' and status = 'open';
create trigger reconciliation_items_no_delete before delete on public.reconciliation_items
  for each row execute function private.refuse_change();
create trigger audit_reconciliation_items after insert or update on public.reconciliation_items
  for each row execute function private.audit_row_change();

-- Where more has been paid (or approved) than is now payable, an item is opened.
create function private.reconcile_assignment(p_assignment uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out bigint;
  v_currency text;
begin
  if private.ledger_table((select program_id from public.assignments where id = p_assignment)) <> 'ledger_entries' then
    return;
  end if;
  v_out := public.assignment_outstanding(p_assignment);
  if v_out >= 0 then
    -- Settled again by later payable amounts (for example the rest of the runs earning).
    update public.reconciliation_items set status = 'resolved', resolved_at = now(),
           resolution_note = 'Settled by later payable amounts'
     where assignment_id = p_assignment and kind = 'overpaid' and status = 'open';
    return;
  end if;
  select currency into v_currency from public.payments where assignment_id = p_assignment order by created_at desc limit 1;
  insert into public.reconciliation_items (assignment_id, kind, amount_minor, currency, detail)
  values (p_assignment, 'overpaid', -v_out, coalesce(v_currency, 'USD'),
          format('Payments exceed what is payable by %s', -v_out))
  on conflict (assignment_id) where kind = 'overpaid' and status = 'open'
  do update set amount_minor = excluded.amount_minor, detail = excluded.detail;
end;
$$;

-- A run that earned and is no longer verified (corrected, disputed, found invalid): its earning and
-- payable amounts are voided; a paid one opens a reconciliation item (QA-017).
create function private.on_run_unverified() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_org uuid;
  v_net bigint;
  v_pay bigint;
  v_n integer;
begin
  if old.quality_status not in ('verified', 'incomplete') or new.quality_status in ('verified', 'incomplete') then
    return null;
  end if;
  v_table := private.ledger_table(new.program_id);
  select organization_id into v_org from public.assignments where id = new.assignment_id;
  execute format('select coalesce(sum(amount_minor), 0), count(*) filter (where kind = ''void'') from public.%I
                   where run_id = $1 and (kind = ''earned'' or (kind = ''void'' and idempotency_key like ''void:earned:%%''))', v_table)
    into v_net, v_n using new.id;
  if v_net <= 0 then
    return null;
  end if;
  perform private.ledger_insert(v_table, new.program_id, new.assignment_id, v_org, new.id, 'void', -v_net, new.currency,
    'void:earned:' || new.id::text || ':' || v_n::text);
  -- Its payable share, if already payable (per run, or within a completion payment).
  execute format('select count(*) from public.%I where assignment_id = $1 and kind = ''payable''
                   and (idempotency_key like ''payable:'' || $2 || ''%%'' or idempotency_key like ''payable:assignment:%%'')', v_table)
    into v_pay using new.assignment_id, new.id::text;
  if v_pay > 0 then
    perform private.ledger_insert(v_table, new.program_id, new.assignment_id, v_org, new.id, 'void', -v_net, new.currency,
      'void:payable:' || new.id::text || ':' || v_n::text);
  end if;
  perform private.reconcile_assignment(new.assignment_id);
  return null;
end;
$$;
create trigger runs_unverified_void after update of quality_status on public.runs
  for each row execute function private.on_run_unverified();

-- Finance or an admin decides: offset against future payments, a repayment request, or resolved.
create function public.resolve_reconciliation(p_item uuid, p_status public.reconciliation_status, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_finance() or (private.is_datafield_admin() and private.has_mfa())) then
    raise exception 'only finance or an admin resolves reconciliation items' using errcode = 'insufficient_privilege';
  end if;
  if p_status = 'open' or length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'choose a resolution and explain it' using errcode = 'check_violation';
  end if;
  update public.reconciliation_items set status = p_status, resolution_note = btrim(p_note), resolved_by = auth.uid(),
         resolved_at = now()
   where id = p_item and status = 'open';
  if not found then
    raise exception 'open item not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Slack: money due goes to the payments channel (codes and amount only)
-- ---------------------------------------------------------------------------
create function private.on_payable() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if new.kind <> 'payable' or new.amount_minor <= 0 or new.idempotency_key like 'offset:%' then
    return null;
  end if;
  insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
  select 'payable:' || new.id::text, 'payments', new.program_id, 'payment_due',
         jsonb_build_object('manufacturer', o.code, 'program', p.code, 'amount_minor', new.amount_minor,
                            'currency', new.currency),
         '/payments/' || new.assignment_id::text
    from public.programs p join public.organizations o on o.id = new.organization_id
   where p.id = new.program_id
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.enqueue_job('notify.slack', 'notify.slack:' || v_id::text, jsonb_build_object('notification_id', v_id));
  end if;
  return null;
end;
$$;
create trigger ledger_entries_notify_payable after insert on public.ledger_entries
  for each row execute function private.on_payable();

-- Worker only: what to email about a notice (owners' addresses and codes; no other company's data).
create function public.notice_to_email(p_notice uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('kind', n.kind, 'organization', o.code, 'program', pr.code,
           'amount_minor', p.amount_minor, 'currency', p.currency, 'assignment_id', p.assignment_id,
           'emails', (select coalesce(jsonb_agg(distinct pf.email), '[]') from public.memberships m
                       join public.membership_roles mr on mr.membership_id = m.id and mr.role = 'company_owner'
                       join public.profiles pf on pf.id = m.user_id
                      where m.organization_id = n.organization_id and m.status = 'active'))
    from public.org_notices n
    join public.organizations o on o.id = n.organization_id
    left join public.payments p on p.id = n.payment_id
    left join public.programs pr on pr.id = p.program_id
   where n.id = p_notice;
$$;

create function public.mark_notice_read(p_notice uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.org_notices set read_at = coalesce(read_at, now()), read_by = coalesce(read_by, auth.uid())
   where id = p_notice and private.is_member_of(organization_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Invoice requirement in generated agreements (p.invoice_required); it is part of the frozen text.
-- ---------------------------------------------------------------------------
create or replace function public.generate_agreement(p_program uuid, p_org uuid, p_template uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_program public.programs;
  v_org public.organizations;
  v_body text;
  v_version integer;
  v_uses text[];
  v_currency text := upper(btrim(p ->> 'currency'));
  v_rate bigint := (p ->> 'rate_per_run_minor')::bigint;
  v_terms public.payment_terms := coalesce(p ->> 'payment_terms', 'at_completion')::public.payment_terms;
  v_runs integer := nullif(p ->> 'runs_assigned', '')::integer;
  v_deposit bigint := coalesce(nullif(p ->> 'deposit_minor', '')::bigint, 0);
  v_text text;
  v_id uuid;
begin
  if not private.is_datafield_admin() then
    raise exception 'only Datafield admins generate agreements' using errcode = 'insufficient_privilege';
  end if;
  select * into v_program from public.programs where id = p_program;
  select * into v_org from public.organizations where id = p_org and kind = 'manufacturer';
  select body into v_body from public.agreement_templates where id = p_template;
  if v_program.id is null or v_org.id is null or v_body is null then
    raise exception 'program, manufacturer or template not found' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.agreements ag
              where ag.program_id = p_program and ag.organization_id = p_org and ag.withdrawn_at is null
                and not exists (select 1 from public.agreement_acceptances acc where acc.agreement_id = ag.id)) then
    raise exception 'a version is already waiting for acceptance; withdraw it first' using errcode = 'P0001';
  end if;
  v_uses := array(select distinct u from jsonb_array_elements_text(coalesce(p -> 'permitted_uses', '[]')) u order by u);
  select coalesce(max(version), 0) + 1 into v_version
    from public.agreements where program_id = p_program and organization_id = p_org;

  v_text := v_body;
  v_text := replace(v_text, '{{datafield_entity}}', 'Datafield entity (to be confirmed)');
  v_text := replace(v_text, '{{manufacturer_name}}', v_org.name);
  v_text := replace(v_text, '{{program_code}}', v_program.code);
  v_text := replace(v_text, '{{program_name}}', v_program.name);
  v_text := replace(v_text, '{{version}}', v_version::text);
  v_text := replace(v_text, '{{start_date}}', coalesce(p ->> 'start_date', 'to be agreed'));
  v_text := replace(v_text, '{{end_date}}', coalesce(p ->> 'end_date', 'to be agreed'));
  v_text := replace(v_text, '{{runs_assigned}}', coalesce(v_runs::text, 'as allocated'));
  v_text := replace(v_text, '{{rate}}', private.money_text(v_rate, v_currency));
  v_text := replace(v_text, '{{deposit}}', private.money_text(v_deposit, v_currency));
  v_text := replace(v_text, '{{payment_terms}}', case v_terms when 'per_verified_run'
    then 'paid per verified run' else 'paid when every assigned run is settled' end);
  v_text := replace(v_text, '{{payment_schedule}}', coalesce(nullif(btrim(p ->> 'payment_schedule'), ''), 'as above'));
  v_text := replace(v_text, '{{partial_data_terms}}', coalesce(nullif(btrim(p ->> 'partial_data_terms'), ''), 'pro rata'));
  v_text := replace(v_text, '{{early_close_terms}}', coalesce(nullif(btrim(p ->> 'early_close_terms'), ''), 'to be agreed'));
  v_text := replace(v_text, '{{payment_due_days}}', coalesce(nullif(p ->> 'payment_due_days', ''), 'to be agreed'));
  v_text := replace(v_text, '{{permitted_uses}}', (
    select string_agg(initcap(replace(u, '_', ' ')) || ': ' ||
                      case when u = any (v_uses) then 'allowed' else 'not allowed' end, E'\n')
      from unnest(array['ai_training', 'evaluation', 'redistribution', 'publication', 'sublicensing']) u));
  if coalesce((p ->> 'invoice_required')::boolean, false) then
    v_text := v_text || E'\n\nInvoices: the manufacturer uploads an invoice before each payment is approved.';
  end if;
  if v_program.program_type <> 'real' then
    v_text := 'SYNTHETIC DEMO AGREEMENT. Not a contract. No money is ever paid under it.' || E'\n\n' || v_text;
  end if;

  insert into public.agreements (program_id, organization_id, version, template_id, currency, rate_per_run_minor,
    payment_terms, partial_data_terms, permitted_uses, terms_text, start_date, end_date, runs_assigned,
    deposit_minor, payment_schedule, early_close_terms, payment_due_days, created_by, invoice_required)
  values (p_program, p_org, v_version, p_template, v_currency, v_rate, v_terms,
    coalesce(nullif(btrim(p ->> 'partial_data_terms'), ''), 'pro_rata'), v_uses, v_text,
    nullif(p ->> 'start_date', '')::date, nullif(p ->> 'end_date', '')::date, v_runs, v_deposit,
    coalesce(btrim(p ->> 'payment_schedule'), ''), coalesce(btrim(p ->> 'early_close_terms'), ''),
    nullif(p ->> 'payment_due_days', '')::integer, auth.uid(),
    coalesce((p ->> 'invoice_required')::boolean, false))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.payment_settings enable row level security;
alter table public.payment_documents enable row level security;
alter table public.org_notices enable row level security;
alter table public.reconciliation_items enable row level security;
revoke all on public.payment_settings, public.payment_documents, public.org_notices, public.reconciliation_items
  from anon, authenticated;
grant select on public.payment_settings, public.payment_documents, public.org_notices, public.reconciliation_items
  to authenticated;

create policy payment_settings_select on public.payment_settings for select to authenticated
  using (private.is_datafield_staff());
create policy payment_documents_select on public.payment_documents for select to authenticated
  using (private.is_datafield_staff() or exists (
    select 1 from public.assignments a where a.id = payment_documents.assignment_id and private.can_see_earnings(a.organization_id)));
create policy org_notices_select on public.org_notices for select to authenticated
  using (private.can_see_earnings(organization_id));
create policy reconciliation_items_select on public.reconciliation_items for select to authenticated
  using (private.is_datafield_staff() or exists (
    select 1 from public.assignments a where a.id = reconciliation_items.assignment_id and private.can_see_earnings(a.organization_id)));
-- The manufacturer sees its own payments once it may see earnings.
drop policy payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using (private.is_datafield_staff() or exists (
    select 1 from public.assignments a where a.id = payments.assignment_id and private.can_see_earnings(a.organization_id)));

revoke all on function private.can_see_earnings(uuid), private.round_half_even(numeric), private.ledger_table(uuid),
  private.ledger_insert(text, uuid, uuid, uuid, uuid, public.ledger_kind, bigint, text, text),
  private.ledger_sum(text, uuid, public.ledger_kind[], text), private.deposit_remaining(text, uuid),
  private.record_deposit(uuid, uuid), private.is_finance(), private.require_approver(uuid),
  private.notice(uuid, text, uuid, text), private.reconcile_assignment(uuid), private.on_run_unverified(),
  private.on_payable(),
  public.set_earnings_visibility(uuid, boolean), public.run_rate(uuid), public.assignment_money(uuid),
  public.set_second_approval_threshold(text, bigint),
  public.register_payment_document(uuid, uuid, public.payment_document_kind, text, text, bigint, text),
  public.confirm_payment_document(uuid), public.void_payment_document(uuid, text), public.assignment_outstanding(uuid),
  public.approve_payment(uuid, text), public.second_approve_payment(uuid),
  public.release_payment(uuid, uuid, text, boolean), public.confirm_payment(uuid, bigint),
  public.dispute_payment(uuid, text), public.reverse_payment(uuid, text),
  public.resolve_reconciliation(uuid, public.reconciliation_status, text), public.notice_to_email(uuid),
  public.mark_notice_read(uuid)
  from public, anon, authenticated;
grant execute on function public.set_earnings_visibility(uuid, boolean), public.run_rate(uuid),
  public.assignment_money(uuid), public.set_second_approval_threshold(text, bigint),
  public.register_payment_document(uuid, uuid, public.payment_document_kind, text, text, bigint, text),
  public.confirm_payment_document(uuid), public.void_payment_document(uuid, text),
  public.approve_payment(uuid, text), public.second_approve_payment(uuid),
  public.release_payment(uuid, uuid, text, boolean), public.confirm_payment(uuid, bigint),
  public.dispute_payment(uuid, text), public.reverse_payment(uuid, text),
  public.resolve_reconciliation(uuid, public.reconciliation_status, text), public.mark_notice_read(uuid)
  to authenticated;
grant execute on function public.notice_to_email(uuid), public.assignment_outstanding(uuid) to service_role;
-- Row-level security policies call this as the signed-in user.
grant execute on function private.can_see_earnings(uuid) to authenticated;
