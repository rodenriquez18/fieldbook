-- M15: manual checklist tasks with proof upload, and retained-sample selection.
--
-- Spec (Instructions and checklist): the checklist is generated from the protocol and sampling
-- plan, "plus manual tasks the designer adds, such as 'Ship retained sample S02 to Datafield' with
-- proof upload". Spec (Detection and audit controls): "Retained-sample re-testing: a share of
-- samples (for example 1 in 10 runs) is shipped to Datafield or an independent lab and re-measured."
--
-- The share is a designer setting per program, off by default (the spec's figure is an example).
-- Runs are picked at random when production is logged, so a manufacturer can't know in advance
-- which run will be re-tested. A picked run gets a "ship retained sample" task and an open
-- retained-sample audit.

-- ---------------------------------------------------------------------------
-- Checklist items
-- ---------------------------------------------------------------------------
create type public.checklist_item_status as enum ('open', 'done', 'not_applicable');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('checklist-proofs', 'checklist-proofs', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  run_id uuid references public.runs (id) on delete restrict,
  sample_id uuid references public.samples (id) on delete restrict,
  kind text not null default 'manual' check (kind in ('manual', 'retained_sample')),
  title text not null check (length(btrim(title)) between 1 and 200),
  instructions text not null default '' check (length(instructions) <= 4000),
  due_date date,
  requires_proof boolean not null default false,
  status public.checklist_item_status not null default 'open',
  -- The proof file: registered, then uploaded straight to private storage, then confirmed.
  proof_path text unique,
  proof_file_name text,
  proof_sha256 text check (proof_sha256 is null or proof_sha256 ~ '^[0-9a-f]{64}$'),
  proof_byte_size bigint check (proof_byte_size is null or proof_byte_size between 1 and 20971520),
  proof_uploaded_by uuid references public.profiles (id) on delete restrict,
  proof_received_at timestamptz,
  completed_by uuid references public.profiles (id) on delete restrict,
  completed_at timestamptz,
  note text not null default '' check (length(note) <= 2000),
  -- Null when Fieldbook created it (a retained-sample pick).
  created_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  check (sample_id is null or run_id is not null),
  check ((status = 'open') = (completed_at is null)),
  check (status <> 'done' or not requires_proof or proof_received_at is not null),
  check (status <> 'not_applicable' or length(btrim(note)) > 0)
);
create index checklist_items_assignment on public.checklist_items (assignment_id);
create index checklist_items_program on public.checklist_items (program_id);
create index checklist_items_run on public.checklist_items (run_id);
create trigger checklist_items_no_delete before delete on public.checklist_items
  for each row execute function private.refuse_change();
create trigger audit_checklist_items after insert or update on public.checklist_items
  for each row execute function private.audit_row_change();

alter table public.checklist_items enable row level security;
-- Datafield staff see every item; a manufacturer sees its own company's items only.
create policy checklist_items_select on public.checklist_items for select to authenticated
  using (
    private.is_datafield_staff()
    or exists (select 1 from public.assignments a
                where a.id = checklist_items.assignment_id and private.is_member_of(a.organization_id))
  );
revoke all on public.checklist_items from anon, authenticated;
grant select on public.checklist_items to authenticated;

-- A designer adds a task for one assignment (optionally one run, optionally one sample of it).
create function public.add_checklist_item(p_assignment uuid, p_run uuid, p_sample uuid, p_title text,
  p_instructions text, p_due_date date, p_requires_proof boolean) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assignments;
  v_id uuid;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers add checklist tasks' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.assignments where id = p_assignment;
  if a.id is null then
    raise exception 'assignment not found' using errcode = 'no_data_found';
  end if;
  if p_run is not null and not exists (select 1 from public.runs r where r.id = p_run and r.assignment_id = a.id) then
    raise exception 'the run is not part of this assignment' using errcode = 'check_violation';
  end if;
  if p_sample is not null and not exists (select 1 from public.samples s where s.id = p_sample and s.run_id = p_run) then
    raise exception 'the sample is not part of this run' using errcode = 'check_violation';
  end if;
  insert into public.checklist_items (program_id, assignment_id, run_id, sample_id, title, instructions, due_date,
    requires_proof, created_by)
  values (a.program_id, a.id, p_run, p_sample, btrim(p_title), coalesce(btrim(p_instructions), ''), p_due_date,
    coalesce(p_requires_proof, false), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Only a member of the manufacturer the task belongs to can work on it.
create function private.checklist_item_for_member(p_item uuid) returns public.checklist_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.checklist_items;
begin
  select ci.* into c from public.checklist_items ci
    join public.assignments a on a.id = ci.assignment_id
   where ci.id = p_item and private.is_member_of(a.organization_id)
   for update of ci;
  if c.id is null then
    raise exception 'task not found' using errcode = 'no_data_found';
  end if;
  if c.status <> 'open' then
    raise exception 'this task is already closed' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

-- Register a proof file before upload; returns where to upload it. A new upload replaces an
-- earlier one while the task is still open.
create function public.register_checklist_proof(p_item uuid, p_file_name text, p_mime_type text, p_byte_size bigint,
  p_sha256 text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.checklist_items := private.checklist_item_for_member(p_item);
  v_path text := c.assignment_id::text || '/' || gen_random_uuid()::text;
begin
  if p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png') then
    raise exception 'upload a PDF, JPEG or PNG' using errcode = 'check_violation';
  end if;
  update public.checklist_items
     set proof_path = v_path, proof_file_name = left(btrim(coalesce(p_file_name, 'proof')), 200),
         proof_sha256 = lower(p_sha256), proof_byte_size = p_byte_size, proof_uploaded_by = auth.uid(),
         proof_received_at = null
   where id = c.id;
  return v_path;
end;
$$;

-- The proof has arrived when storage holds a file of the registered size.
create function public.confirm_checklist_proof(p_item uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.checklist_items := private.checklist_item_for_member(p_item);
  v_size bigint;
begin
  if c.proof_path is null then
    raise exception 'no proof file registered' using errcode = 'P0001';
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'checklist-proofs' and o.name = c.proof_path;
  if v_size is null or v_size <> c.proof_byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.checklist_items set proof_received_at = now() where id = c.id;
  return now();
end;
$$;

-- The manufacturer marks the task done (with its proof, when the task asks for one).
create function public.complete_checklist_item(p_item uuid, p_note text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.checklist_items := private.checklist_item_for_member(p_item);
begin
  if c.requires_proof and c.proof_received_at is null then
    raise exception 'upload the proof first' using errcode = 'P0001';
  end if;
  update public.checklist_items
     set status = 'done', completed_by = auth.uid(), completed_at = now(), note = coalesce(btrim(p_note), '')
   where id = c.id;
end;
$$;

-- A designer closes a task that no longer applies, with a reason.
create function public.mark_checklist_item_not_applicable(p_item uuid, p_reason text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers close checklist tasks' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give a reason' using errcode = 'check_violation';
  end if;
  update public.checklist_items
     set status = 'not_applicable', completed_by = auth.uid(), completed_at = now(), note = btrim(p_reason)
   where id = p_item and status = 'open';
  if not found then
    raise exception 'open task not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Retained-sample selection
-- ---------------------------------------------------------------------------
alter table public.programs add column retained_sample_every integer
  check (retained_sample_every is null or retained_sample_every between 1 and 1000);

create function public.set_retained_sample_rate(p_program uuid, p_every integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers set the retained-sample share' using errcode = 'insufficient_privilege';
  end if;
  update public.programs set retained_sample_every = p_every where id = p_program;
  if not found then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- When production is logged, pick the run at random (1 in N): its first sample is to be shipped to
-- Datafield for re-testing, and a retained-sample audit is opened.
create function private.on_run_produced_pick_retained() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_every integer;
  s public.samples;
begin
  if new.stage <> 'produced' or old.stage = 'produced' or new.assignment_id is null then
    return new;
  end if;
  select retained_sample_every into v_every from public.programs where id = new.program_id;
  if v_every is null or random() >= 1.0 / v_every then
    return new;
  end if;
  select * into s from public.samples where run_id = new.id order by code limit 1;
  if s.id is null then
    return new;
  end if;
  insert into public.checklist_items (program_id, assignment_id, run_id, sample_id, kind, title, instructions,
    requires_proof)
  values (new.program_id, new.assignment_id, new.id, s.id, 'retained_sample',
    'Ship retained sample ' || s.code || ' to Datafield',
    'This run was picked at random for re-testing. Keep the sample as stored, ship it to Datafield, and upload proof of shipment (for example the courier receipt).',
    true);
  insert into public.audits (run_id, kind, reason)
  values (new.id, 'retained_sample', 'Picked at random for retained-sample re-testing (1 in ' || v_every || ' runs)');
  return new;
end;
$$;
create trigger runs_pick_retained_sample after update of stage on public.runs
  for each row execute function private.on_run_produced_pick_retained();

-- ---------------------------------------------------------------------------
-- Performance history (spec: Manufacturer qualification > performance history, visible to
-- Datafield only): verified-run rate, correction rate, late or missed observations and audit
-- results, across the manufacturer's real programs. Synthetic and internal-test programs never
-- count towards a partner's record.
-- ---------------------------------------------------------------------------
create function public.manufacturer_performance(p_org uuid) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_datafield_staff() then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  return (
    with r as (
      select runs.* from public.runs
        join public.assignments a on a.id = runs.assignment_id
        join public.programs p on p.id = runs.program_id
       where a.organization_id = p_org and p.program_type = 'real'
    ),
    reviewed as (select distinct v.run_id from public.reviews v where v.run_id in (select id from r)),
    corrected as (
      select distinct v.run_id from public.reviews v
       where v.run_id in (select id from r) and v.decision = 'needs_correction'
    ),
    o as (
      select ob.* from public.observations ob where ob.run_id in (select id from r) and ob.kind = 'scheduled'
    ),
    au as (select ad.* from public.audits ad where ad.run_id in (select id from r))
    select jsonb_build_object(
      'runs_produced', (select count(*) from r where stage = 'produced'),
      'runs_verified', (select count(*) from r where quality_status = 'verified'),
      'runs_reviewed', (select count(*) from reviewed),
      'runs_corrected', (select count(*) from corrected),
      'observations_due', (select count(*) from o where status <> 'scheduled' and status <> 'not_applicable'),
      'observations_late', (select count(*) from o where late),
      'observations_missed', (select count(*) from o where status = 'missed'),
      'audits_open', (select count(*) from au where status = 'open'),
      'audits_closed', (select count(*) from au where status <> 'open'),
      'recent_audits', coalesce((
        select jsonb_agg(x order by x ->> 'opened_at' desc) from (
          select jsonb_build_object('kind', au.kind, 'status', au.status, 'reason', au.reason,
                                    'result', au.result_note, 'opened_at', au.opened_at, 'run', r.code,
                                    'program', p.code) x
            from au join r on r.id = au.run_id join public.programs p on p.id = r.program_id
           order by au.opened_at desc limit 5) recent), '[]'::jsonb)
    ));
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.add_checklist_item(uuid, uuid, uuid, text, text, date, boolean),
  private.checklist_item_for_member(uuid),
  public.register_checklist_proof(uuid, text, text, bigint, text), public.confirm_checklist_proof(uuid),
  public.complete_checklist_item(uuid, text), public.mark_checklist_item_not_applicable(uuid, text),
  public.set_retained_sample_rate(uuid, integer), private.on_run_produced_pick_retained(),
  public.manufacturer_performance(uuid)
  from public, anon, authenticated;
grant execute on function public.add_checklist_item(uuid, uuid, uuid, text, text, date, boolean),
  public.register_checklist_proof(uuid, text, text, bigint, text), public.confirm_checklist_proof(uuid),
  public.complete_checklist_item(uuid, text), public.mark_checklist_item_not_applicable(uuid, text),
  public.set_retained_sample_rate(uuid, integer), public.manufacturer_performance(uuid) to authenticated;
