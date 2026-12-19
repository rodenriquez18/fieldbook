-- An equipment check before the first paid batch (ADR 0009, Sam's protocol: "the sensors are
-- reading and the clocks match before the first real batch"). A program option. When it is on, a
-- company can't log production on a run of that program until it has recorded a passed check:
-- * every machine scanned by its QR label (the sensor kit included), each calibrated and confirmed
--   reading by the person checking;
-- * every Tenkara-approved machine the program's steps require is among them;
-- * the phone's clock within 2 minutes of the server's (the x-device-now header, as for photos).
-- A failed check is kept with what failed; the company fixes it and checks again. Checks are
-- append-only. Production stays a paid batch whatever the experiment's outcome: the check is about
-- the set-up, never about results.

alter table public.programs add column equipment_check_required boolean not null default false;
grant select (equipment_check_required) on public.programs to authenticated;

create table public.equipment_checks (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  -- The run it was recorded from (any run of the program at that company).
  run_id uuid not null references public.runs (id) on delete restrict,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  recorded_at timestamptz not null default now(),
  device_offset_ms integer,
  passed boolean not null,
  -- What failed: [{ "kind": "not_calibrated" | "no_reading" | "missing" | "phone_clock", "detail": text }].
  problems jsonb not null default '[]' check (jsonb_typeof(problems) = 'array'),
  note text not null default '' check (length(note) <= 2000),
  check (passed = (problems = '[]'::jsonb))
);
create index equipment_checks_program_org on public.equipment_checks (program_id, organization_id);

create table public.equipment_check_items (
  check_id uuid not null references public.equipment_checks (id) on delete restrict,
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  scan_method public.scan_method not null,
  calibrated boolean not null,
  reading_ok boolean not null,
  primary key (check_id, equipment_id)
);
create index equipment_check_items_equipment on public.equipment_check_items (equipment_id);

create trigger equipment_checks_append_only before update or delete on public.equipment_checks
  for each row execute function private.refuse_change();
create trigger equipment_check_items_append_only before update or delete on public.equipment_check_items
  for each row execute function private.refuse_change();
create trigger audit_equipment_checks after insert on public.equipment_checks
  for each row execute function private.audit_row_change();

alter table public.equipment_checks enable row level security;
alter table public.equipment_check_items enable row level security;
revoke all on public.equipment_checks, public.equipment_check_items from anon, authenticated;
grant select on public.equipment_checks, public.equipment_check_items to authenticated;
create policy equipment_checks_select on public.equipment_checks for select to authenticated
  using ((select private.is_datafield_staff()) or organization_id in (select private.my_org_ids()));
create policy equipment_check_items_select on public.equipment_check_items for select to authenticated
  using (check_id in (select id from public.equipment_checks));

-- Has this company passed the check for this program?
create function private.equipment_check_passed(p_program uuid, p_org uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.equipment_checks
                  where program_id = p_program and organization_id = p_org and passed);
$$;
revoke all on function private.equipment_check_passed(uuid, uuid) from public, anon, authenticated;

-- The company records a check from one of its runs: p_items is
-- [{ "code": "EQ-…", "method": "camera" | "typed", "reading_ok": true | false }].
create function public.record_equipment_check(p_run uuid, p_items jsonb, p_note text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  v_org uuid;
  v_item jsonb;
  v_code text;
  e public.equipment;
  v_seen uuid[] := '{}';
  v_rows jsonb := '[]';
  v_problems jsonb := '[]';
  v_offset integer;
  v_id uuid;
  v_calibrated boolean;
  v_missing record;
begin
  select * into r from public.runs where id = p_run;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  v_org := private.run_org(p_run);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'scan at least one machine' using errcode = 'check_violation';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'at most 50 machines in one check' using errcode = 'check_violation';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_code := upper(btrim(coalesce(v_item ->> 'code', '')));
    select * into e from public.equipment where label_code = v_code and organization_id = v_org;
    if not found then
      raise exception 'no equipment with code % in your company''s register', v_code using errcode = 'no_data_found';
    end if;
    if e.retired_at is not null then
      raise exception '% is retired', e.name using errcode = 'P0001';
    end if;
    if e.id = any (v_seen) then
      continue;
    end if;
    v_seen := v_seen || e.id;
    v_calibrated := private.equipment_calibrated(e.id);
    v_rows := v_rows || jsonb_build_object('equipment_id', e.id,
      'scan_method', case when v_item ->> 'method' = 'camera' then 'camera' else 'typed' end,
      'calibrated', v_calibrated, 'reading_ok', coalesce((v_item ->> 'reading_ok')::boolean, false));
    if not v_calibrated then
      v_problems := v_problems || jsonb_build_object('kind', 'not_calibrated', 'detail', e.name || ' (' || v_code || ')');
    end if;
    if not coalesce((v_item ->> 'reading_ok')::boolean, false) then
      v_problems := v_problems || jsonb_build_object('kind', 'no_reading', 'detail', e.name || ' (' || v_code || ')');
    end if;
  end loop;

  -- Every approved machine the program's steps require (on the versions this company runs).
  for v_missing in
    select distinct ae.name, ae.model from public.process_steps ps
      join public.approved_equipment ae on ae.id = ps.approved_equipment_id
     where ps.equipment_required
       and ps.protocol_version_id in (select x.protocol_version_id from public.runs x
                                        where x.program_id = r.program_id and private.run_org(x.id) = v_org)
       and not exists (select 1 from public.equipment q
                        where q.id = any (v_seen) and q.approved_equipment_id = ae.id)
     order by 1, 2
  loop
    v_problems := v_problems || jsonb_build_object('kind', 'missing',
      'detail', btrim(v_missing.name || ' ' || coalesce(v_missing.model, '')));
  end loop;

  v_offset := private.request_device_offset_ms();
  if v_offset is null or abs(v_offset) > 120000 then
    v_problems := v_problems || jsonb_build_object('kind', 'phone_clock',
      'detail', coalesce(round(v_offset / 1000.0)::text || ' s', 'unknown'));
  end if;

  insert into public.equipment_checks (program_id, organization_id, run_id, recorded_by, device_offset_ms,
                                       passed, problems, note)
  values (r.program_id, v_org, p_run, auth.uid(), v_offset, v_problems = '[]'::jsonb, v_problems,
          coalesce(btrim(p_note), ''))
  returning id into v_id;
  insert into public.equipment_check_items (check_id, equipment_id, scan_method, calibrated, reading_ok)
  select v_id, (x ->> 'equipment_id')::uuid, (x ->> 'scan_method')::public.scan_method,
         (x ->> 'calibrated')::boolean, (x ->> 'reading_ok')::boolean
    from jsonb_array_elements(v_rows) x;
  return v_id;
end;
$$;
revoke all on function public.record_equipment_check(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_equipment_check(uuid, jsonb, text) to authenticated;

-- Tenkara turns the check on or off for a program.
create function public.set_equipment_check_required(p_program uuid, p_on boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers set how a program''s work is checked' using errcode = 'insufficient_privilege';
  end if;
  update public.programs set equipment_check_required = coalesce(p_on, false) where id = p_program;
  if not found then
    raise exception 'program not found' using errcode = 'no_data_found';
  end if;
end;
$$;
revoke all on function public.set_equipment_check_required(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_equipment_check_required(uuid, boolean) to authenticated;

-- No production on a program that needs the check until this company has passed it.
create function private.require_equipment_check() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.stage = 'committed' and new.stage = 'produced'
     and exists (select 1 from public.programs p where p.id = new.program_id and p.equipment_check_required)
     and not private.equipment_check_passed(new.program_id, private.run_org(new.id)) then
    raise exception 'record a passed equipment check before the first batch: scan the sensor kit and the required machines'
      using errcode = 'P0001', hint = 'equipment_check';
  end if;
  return new;
end;
$$;
revoke all on function private.require_equipment_check() from public, anon, authenticated;
create trigger runs_require_equipment_check before update on public.runs
  for each row execute function private.require_equipment_check();
