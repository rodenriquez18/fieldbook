-- M10 Review and verification (spec: Review, verification and anti-fraud; Corrections and revision
-- history; Payments > Disputes).
--   Corrections: a recorded value is never overwritten. A correction records a new measurement and
--   a revision with the old value, new value, who, when and why; the old measurement is only marked
--   as superseded. Correcting a verified record sends it back to Pending review (QA-024).
--   Disputes: a company owner can dispute a rejection; a second reviewer decides (EC-33).
--   Random evidence requests: a live photo of a named sample, showing a one-time code, within a time
--   limit; one that expires unanswered flags the run and opens an audit (QA-029).
--   Audits: risk-based checks (live call, site visit, retained sample, documents). A run with an
--   open audit can't be verified.

-- ---------------------------------------------------------------------------
-- Corrections and revisions
-- ---------------------------------------------------------------------------
alter table public.measurements
  add column superseded_by uuid references public.measurements (id) on delete restrict;
create index measurements_current on public.measurements (run_id) where superseded_by is null;

-- Measurements stay append-only; the one permitted change is marking a row superseded, once.
create function private.measurements_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.superseded_by is null and new.superseded_by is not null
     and (to_jsonb(new) - 'superseded_by') = (to_jsonb(old) - 'superseded_by') then
    return new;
  end if;
  raise exception 'measurements is append-only' using errcode = 'P0001';
end;
$$;
drop trigger measurements_append_only on public.measurements;
create trigger measurements_append_only before update or delete on public.measurements
  for each row execute function private.measurements_guard();

create table public.revisions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  variable_id uuid not null references public.variables (id) on delete restrict,
  old_measurement_id uuid not null unique references public.measurements (id) on delete restrict,
  new_measurement_id uuid not null unique references public.measurements (id) on delete restrict,
  old_value jsonb not null,
  new_value jsonb not null,
  reason text not null check (length(btrim(reason)) > 0),
  actor uuid not null references public.profiles (id) on delete restrict,
  -- The run's revision after the correction (reviews name the revision they judged).
  run_revision integer not null,
  created_at timestamptz not null default now()
);
create index revisions_run on public.revisions (run_id, created_at);
create trigger revisions_append_only before update or delete on public.revisions
  for each row execute function private.refuse_change();
create trigger audit_revisions after insert on public.revisions
  for each row execute function private.audit_row_change();

-- A measurement's value as a small JSON object, for the revision history.
create function private.measurement_value(m public.measurements) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'value', coalesce(to_jsonb(m.value_number), to_jsonb(m.value_boolean), to_jsonb(m.value_text), m.value_json),
    'unit', m.unit, 'equipment_id', m.equipment_id, 'note', nullif(m.note, '')));
$$;

-- The manufacturer corrects one recorded value, with a reason.
create function public.correct_measurement(p_measurement uuid, p_entry jsonb, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.measurements;
  r public.runs;
  v_var public.variables;
  v_new uuid;
  v_new_row public.measurements;
  v_was public.data_quality;
begin
  select * into m from public.measurements where id = p_measurement for update;
  if not found or not private.can_record_on_run(m.run_id) then
    raise exception 'measurement not found' using errcode = 'no_data_found';
  end if;
  if m.superseded_by is not null then
    raise exception 'this value was already corrected; correct the latest value' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason for the correction' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = m.run_id for update;
  if r.quality_status not in ('pending_review', 'needs_correction', 'verified') then
    raise exception 'this run is % and can''t be corrected here', r.quality_status using errcode = 'P0001';
  end if;
  select * into v_var from public.variables where id = m.variable_id;
  v_new := private.record_measurement(m.run_id, v_var, p_entry, m.target_value, m.sample_id, m.observation_id);
  select * into v_new_row from public.measurements where id = v_new;
  update public.measurements set superseded_by = v_new where id = m.id;

  v_was := r.quality_status;
  update public.runs
     set revision = revision + 1,
         quality_status = 'pending_review',
         expert_status = case when v_was = 'pending_review' then expert_status else 'not_required' end
   where id = r.id
  returning * into r;
  if m.observation_id is not null then
    update public.observations set status = 'submitted' where id = m.observation_id and status = 'needs_correction';
  end if;

  insert into public.revisions (run_id, variable_id, old_measurement_id, new_measurement_id, old_value, new_value,
    reason, actor, run_revision)
  values (r.id, m.variable_id, m.id, v_new, private.measurement_value(m), private.measurement_value(v_new_row),
    btrim(p_reason), auth.uid(), r.revision);

  if v_was = 'verified' then
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (r.id, m.sample_id, m.observation_id, v_new, 'corrected_after_verification',
            format('%s corrected after verification: %s', v_var.name, btrim(p_reason)), 2);
    -- Paid data is reconciled, never rewritten (spec: Payments > Reconciliation).
    if exists (select 1 from public.payments p where p.assignment_id = r.assignment_id) then
      insert into public.flags (run_id, measurement_id, kind, detail, risk_weight)
      values (r.id, v_new, 'correction_after_payment',
              format('%s corrected after payment: reconcile the payment', v_var.name), 5);
    end if;
  end if;
  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Audits
-- ---------------------------------------------------------------------------
create type public.audit_kind as enum ('video_call', 'site_visit', 'retained_sample', 'document_check');
create type public.audit_status as enum ('open', 'passed', 'failed');

create table public.audits (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  kind public.audit_kind not null,
  reason text not null check (length(btrim(reason)) > 0),
  status public.audit_status not null default 'open',
  -- Null when Fieldbook opened it (for example an expired evidence request).
  opened_by uuid references public.profiles (id) on delete restrict,
  opened_at timestamptz not null default now(),
  result_note text not null default '',
  closed_by uuid references public.profiles (id) on delete restrict,
  closed_at timestamptz,
  check ((status = 'open') = (closed_at is null)),
  check (status = 'open' or length(btrim(result_note)) > 0)
);
create index audits_run on public.audits (run_id);
create trigger audits_no_delete before delete on public.audits
  for each row execute function private.refuse_change();
create trigger audit_audits after insert or update on public.audits
  for each row execute function private.audit_row_change();

create function private.is_reviewer() returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.is_datafield_role('data_reviewer') or private.is_datafield_role('admin'); $$;

create function public.open_audit(p_run uuid, p_kind public.audit_kind, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_reviewer() then
    raise exception 'only data reviewers open audits' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.runs where id = p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  insert into public.audits (run_id, kind, reason, opened_by)
  values (p_run, p_kind, btrim(coalesce(p_reason, '')), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create function public.close_audit(p_audit uuid, p_passed boolean, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.audits;
begin
  if not private.is_reviewer() then
    raise exception 'only data reviewers close audits' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.audits where id = p_audit for update;
  if not found then
    raise exception 'audit not found' using errcode = 'no_data_found';
  end if;
  if a.status <> 'open' then
    raise exception 'this audit is already closed' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'record what the audit found' using errcode = 'check_violation';
  end if;
  update public.audits set status = case when p_passed then 'passed' else 'failed' end::public.audit_status,
         result_note = btrim(p_note), closed_by = auth.uid(), closed_at = now()
   where id = p_audit;
  if not p_passed then
    insert into public.flags (run_id, kind, detail, risk_weight)
    values (a.run_id, 'audit_failed', format('Audit failed: %s', btrim(p_note)), 8);
  end if;
end;
$$;

-- A run with an open audit can't be verified (data review or expert verification).
create function private.refuse_verify_during_audit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.decision = 'verified' and exists (select 1 from public.audits where run_id = new.run_id and status = 'open') then
    raise exception 'this run has an open audit; close it before verifying' using errcode = 'P0001', hint = 'QA-029';
  end if;
  return new;
end;
$$;
create trigger reviews_refuse_verify_during_audit before insert on public.reviews
  for each row execute function private.refuse_verify_during_audit();

-- ---------------------------------------------------------------------------
-- Random evidence requests
-- ---------------------------------------------------------------------------
create type public.evidence_request_status as enum ('requested', 'answered', 'expired');

create table public.evidence_requests (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  sample_id uuid not null references public.samples (id) on delete restrict,
  -- Shown in the app; the operator holds it in frame with the sample label.
  code text not null check (code ~ '^[A-Z0-9]{6}$'),
  requested_by uuid references public.profiles (id) on delete restrict,
  requested_at timestamptz not null default now(),
  due_at timestamptz not null,
  status public.evidence_request_status not null default 'requested',
  evidence_id uuid references public.evidence (id) on delete restrict,
  answered_at timestamptz,
  check (due_at > requested_at),
  check ((status = 'answered') = (evidence_id is not null and answered_at is not null))
);
create index evidence_requests_sample on public.evidence_requests (sample_id);
create index evidence_requests_open on public.evidence_requests (due_at) where status = 'requested';
create trigger evidence_requests_no_delete before delete on public.evidence_requests
  for each row execute function private.refuse_change();

create function private.new_request_code() returns text
language sql
volatile
set search_path = ''
as $$ select upper(substr(translate(encode(extensions.gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 6)); $$;

create function private.create_evidence_request(p_sample uuid, p_hours integer) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.samples;
  v_code text;
  v_id uuid;
begin
  select * into s from public.samples where id = p_sample;
  if not found then
    raise exception 'sample not found' using errcode = 'no_data_found';
  end if;
  if s.status <> 'active' then
    raise exception 'the sample is not active' using errcode = 'P0001';
  end if;
  if p_hours is null or p_hours not between 1 and 168 then
    raise exception 'give a time limit between 1 and 168 hours' using errcode = 'check_violation';
  end if;
  loop
    v_code := private.new_request_code();
    exit when length(v_code) = 6 and v_code ~ '^[A-Z0-9]{6}$';
  end loop;
  insert into public.evidence_requests (run_id, sample_id, code, requested_by, due_at)
  values (s.run_id, s.id, v_code, auth.uid(), now() + make_interval(hours => p_hours))
  returning id into v_id;
  return v_id;
end;
$$;

-- A reviewer asks for a live photo of one sample.
create function public.request_evidence(p_sample uuid, p_hours integer default 24) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_reviewer() then
    raise exception 'only data reviewers request evidence' using errcode = 'insufficient_privilege';
  end if;
  return private.create_evidence_request(p_sample, p_hours);
end;
$$;

-- A reviewer asks for live photos of randomly chosen active samples of a program (spot checks).
create function public.request_random_evidence(p_program uuid, p_count integer, p_hours integer default 24)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s uuid;
  v_n integer := 0;
begin
  if not private.is_reviewer() then
    raise exception 'only data reviewers request evidence' using errcode = 'insufficient_privilege';
  end if;
  if p_count is null or p_count not between 1 and 50 then
    raise exception 'ask for between 1 and 50 samples' using errcode = 'check_violation';
  end if;
  for s in
    select x.id from public.samples x join public.runs r on r.id = x.run_id
     where r.program_id = p_program and x.status = 'active'
       and not exists (select 1 from public.evidence_requests e where e.sample_id = x.id and e.status = 'requested')
     order by random() limit p_count
  loop
    perform private.create_evidence_request(s, p_hours);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The operator answers with a photo of that sample, taken in the app after the request.
create function public.answer_evidence_request(p_request uuid, p_evidence uuid) returns timestamptz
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
  return now();
end;
$$;

-- Worker only: requests past their time limit expire; the run is flagged and an audit opened.
create function public.sweep_evidence_requests() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  q record;
  v_n integer := 0;
begin
  for q in
    update public.evidence_requests e set status = 'expired'
     where e.status = 'requested' and e.due_at <= now()
    returning e.id, e.run_id, e.sample_id, e.code
  loop
    insert into public.flags (run_id, sample_id, kind, detail, risk_weight)
    select q.run_id, q.sample_id, 'evidence_request_expired',
           format('Evidence request %s for %s expired unanswered', q.code, s.code), 5
      from public.samples s where s.id = q.sample_id;
    insert into public.audits (run_id, kind, reason)
    select q.run_id, 'video_call', format('Evidence request %s for %s expired unanswered', q.code, s.code)
      from public.samples s where s.id = q.sample_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Disputes
-- ---------------------------------------------------------------------------
create type public.dispute_status as enum ('open', 'upheld', 'rejected');

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  -- The rejection being disputed.
  review_id uuid not null references public.reviews (id) on delete restrict,
  reason text not null check (length(btrim(reason)) > 0),
  opened_by uuid not null references public.profiles (id) on delete restrict,
  opened_at timestamptz not null default now(),
  status public.dispute_status not null default 'open',
  decided_by uuid references public.profiles (id) on delete restrict,
  decided_at timestamptz,
  decision_note text not null default '',
  check ((status = 'open') = (decided_at is null)),
  check (status = 'open' or length(btrim(decision_note)) > 0)
);
create unique index disputes_one_open on public.disputes (run_id) where status = 'open';
create trigger disputes_no_delete before delete on public.disputes
  for each row execute function private.refuse_change();
create trigger audit_disputes after insert or update on public.disputes
  for each row execute function private.audit_row_change();

create function public.open_dispute(p_run uuid, p_reason text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_org uuid;
  v_review uuid;
  v_id uuid;
begin
  select * into r from public.runs where id = p_run;
  select organization_id into v_org from public.assignments where id = r.assignment_id;
  if r.id is null or v_org is null or not private.has_role(v_org, 'company_owner') then
    raise exception 'only the company owner disputes a rejection' using errcode = 'insufficient_privilege';
  end if;
  if r.quality_status <> 'invalid' then
    raise exception 'only a rejected (invalid) run can be disputed' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'explain why the rejection is wrong' using errcode = 'check_violation';
  end if;
  select id into v_review from public.reviews
   where run_id = p_run and decision = 'invalid' order by decided_at desc limit 1;
  if v_review is null then
    raise exception 'no rejection to dispute' using errcode = 'P0001';
  end if;
  insert into public.disputes (run_id, review_id, reason, opened_by)
  values (p_run, v_review, btrim(p_reason), auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

-- A second reviewer decides: upheld reopens the run for review; rejected keeps it invalid.
create function public.decide_dispute(p_dispute uuid, p_uphold boolean, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.disputes;
begin
  if not private.is_reviewer() then
    raise exception 'only data reviewers decide disputes' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.disputes where id = p_dispute for update;
  if not found then
    raise exception 'dispute not found' using errcode = 'no_data_found';
  end if;
  if d.status <> 'open' then
    raise exception 'this dispute is already decided' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reviews where id = d.review_id and reviewer = auth.uid()) then
    raise exception 'a second reviewer decides the dispute, not the one who rejected the run'
      using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'explain the decision' using errcode = 'check_violation';
  end if;
  update public.disputes set status = case when p_uphold then 'upheld' else 'rejected' end::public.dispute_status,
         decided_by = auth.uid(), decided_at = now(), decision_note = btrim(p_note)
   where id = p_dispute;
  if p_uphold then
    update public.runs set quality_status = 'pending_review', expert_status = 'not_required', revision = revision + 1
     where id = d.run_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.revisions enable row level security;
alter table public.audits enable row level security;
alter table public.evidence_requests enable row level security;
alter table public.disputes enable row level security;
revoke all on public.revisions, public.audits, public.evidence_requests, public.disputes from anon, authenticated;
grant select on public.revisions, public.audits, public.evidence_requests, public.disputes to authenticated;

create policy revisions_select on public.revisions for select to authenticated
  using (private.can_read_run(run_id));
-- Audits are Datafield's internal checks.
create policy audits_select on public.audits for select to authenticated
  using (private.is_datafield_staff());
create policy evidence_requests_select on public.evidence_requests for select to authenticated
  using (private.can_read_run(run_id));
create policy disputes_select on public.disputes for select to authenticated
  using (private.can_read_run(run_id));

revoke all on function private.measurements_guard(), private.measurement_value(public.measurements),
  private.is_reviewer(), private.refuse_verify_during_audit(), private.new_request_code(),
  private.create_evidence_request(uuid, integer),
  public.correct_measurement(uuid, jsonb, text), public.open_audit(uuid, public.audit_kind, text),
  public.close_audit(uuid, boolean, text), public.request_evidence(uuid, integer),
  public.request_random_evidence(uuid, integer, integer), public.answer_evidence_request(uuid, uuid),
  public.sweep_evidence_requests(), public.open_dispute(uuid, text), public.decide_dispute(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.correct_measurement(uuid, jsonb, text), public.open_audit(uuid, public.audit_kind, text),
  public.close_audit(uuid, boolean, text), public.request_evidence(uuid, integer),
  public.request_random_evidence(uuid, integer, integer), public.answer_evidence_request(uuid, uuid),
  public.open_dispute(uuid, text), public.decide_dispute(uuid, boolean, text)
  to authenticated;
grant execute on function public.sweep_evidence_requests() to service_role;
