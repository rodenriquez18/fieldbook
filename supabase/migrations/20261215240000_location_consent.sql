-- Photo location with consent (spec Evidence capture: "Location is off by default; a program can
-- require it with the manufacturer's consent").
--
-- A designer marks a program as requiring photo location. Each manufacturer's company owner gives
-- (or withdraws) consent for its assignment. Only when both hold does Fieldbook store a photo's
-- location, in a separate table only Datafield staff can read; it is never exported (releases strip
-- location, spec Dataset Studio step 4). A photo that arrives without the location the program
-- requires is flagged for review. Withdrawing consent stops collection at once.

alter table public.programs add column require_location boolean not null default false;
alter table public.assignments
  add column location_consent_at timestamptz,
  add column location_consent_by uuid references public.profiles (id) on delete restrict,
  add constraint assignments_location_consent check ((location_consent_at is null) = (location_consent_by is null));
-- assignments is readable column by column; the company page shows whether consent was given.
grant select (location_consent_at) on public.assignments to authenticated;

create table public.evidence_locations (
  evidence_id uuid primary key references public.evidence (id) on delete restrict,
  latitude numeric(9, 6) not null check (latitude between -90 and 90),
  longitude numeric(9, 6) not null check (longitude between -180 and 180),
  accuracy_m numeric(10, 1) check (accuracy_m >= 0),
  recorded_at timestamptz not null default now()
);
create trigger evidence_locations_append_only before update or delete on public.evidence_locations
  for each row execute function private.refuse_change();
alter table public.evidence_locations enable row level security;
create policy evidence_locations_select on public.evidence_locations for select to authenticated
  using (private.is_datafield_staff());
revoke all on public.evidence_locations from anon, authenticated;
grant select on public.evidence_locations to authenticated;

-- Location is collected for this run: the program requires it and its manufacturer consented.
create function private.location_wanted(p_run uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.require_location and a.location_consent_at is not null
      from public.runs r
      join public.programs p on p.id = r.program_id
      join public.assignments a on a.id = r.assignment_id
     where r.id = p_run), false);
$$;

-- For the capture screen: whether to ask the phone for its location (only someone who records on
-- the run gets an answer).
create function public.run_location_wanted(p_run uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_record_on_run(p_run) and private.location_wanted(p_run);
$$;

create function public.set_location_requirement(p_program uuid, p_required boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers set what a program collects' using errcode = 'insufficient_privilege';
  end if;
  update public.programs set require_location = coalesce(p_required, false) where id = p_program;
  if not found then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- The company owner consents for its own assignment, or withdraws consent.
create function public.set_location_consent(p_assignment uuid, p_consent boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.assignments where id = p_assignment;
  if v_org is null or not private.has_role(v_org, 'company_owner') then
    raise exception 'only the company owner gives or withdraws location consent' using errcode = 'insufficient_privilege';
  end if;
  update public.assignments
     set location_consent_at = case when p_consent then coalesce(location_consent_at, now()) end,
         location_consent_by = case when p_consent then coalesce(location_consent_by, auth.uid()) end
   where id = p_assignment;
end;
$$;

-- The uploader records where the photo was taken, only while collection is allowed.
create function public.record_evidence_location(p_evidence uuid, p_latitude numeric, p_longitude numeric,
  p_accuracy_m numeric) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.evidence;
begin
  select * into e from public.evidence where id = p_evidence;
  if e.id is null or e.uploaded_by is distinct from auth.uid() then
    raise exception 'evidence not found' using errcode = 'no_data_found';
  end if;
  if not private.location_wanted(e.run_id) then
    raise exception 'location is not collected for this run' using errcode = 'P0001';
  end if;
  insert into public.evidence_locations (evidence_id, latitude, longitude, accuracy_m)
  values (p_evidence, round(p_latitude, 6), round(p_longitude, 6), round(p_accuracy_m, 1))
  on conflict (evidence_id) do nothing;
end;
$$;

-- A photo that arrives without the required location is flagged for review.
create function private.flag_missing_location() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'photo' and private.location_wanted(new.run_id)
     and not exists (select 1 from public.evidence_locations l where l.evidence_id = new.id) then
    perform private.add_flag(new.run_id, 'location_missing',
      'The photo arrived without the location this program requires', 1, new.sample_id, new.observation_id);
  end if;
  return new;
end;
$$;
create trigger evidence_flag_missing_location after update of received_at on public.evidence
  for each row when (old.received_at is null and new.received_at is not null)
  execute function private.flag_missing_location();

-- No audit trigger on evidence_locations: the audit log copies row contents, and coordinates must
-- stay in this staff-only table. Consent changes are audited with the assignment.

revoke all on function private.location_wanted(uuid), private.flag_missing_location(),
  public.run_location_wanted(uuid), public.set_location_requirement(uuid, boolean),
  public.set_location_consent(uuid, boolean), public.record_evidence_location(uuid, numeric, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.run_location_wanted(uuid), public.set_location_requirement(uuid, boolean),
  public.set_location_consent(uuid, boolean), public.record_evidence_location(uuid, numeric, numeric, numeric)
  to authenticated;
