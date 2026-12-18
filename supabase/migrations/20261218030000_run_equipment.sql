-- The sensor kit on a run (Sam's process protocol: Tenkara brings power loggers, sound sensors,
-- temperature probes, a pump scale and room loggers; ADR 0009). Every machine in a company's
-- register, Tenkara-owned kit included, gets a QR label code. The company scans the kit onto a run;
-- the run then says which devices recorded it and whether each was calibrated at that moment.
-- * equipment.label_code: 'EQ-' and 8 hex characters, unique, set by the server.
-- * run_equipment: one row per machine and run, append-only; read by the run's readers.
-- * attach_run_equipment(run, code, method): the company's operators, supervisors and owner, on a
--   committed or produced run not yet verified, for a machine of the run's company, not retired.

alter table public.equipment add column label_code text;
update public.equipment set label_code = 'EQ-' || upper(encode(extensions.gen_random_bytes(4), 'hex'))
 where label_code is null;
alter table public.equipment alter column label_code set not null;
alter table public.equipment add constraint equipment_label_code_key unique (label_code);
alter table public.equipment add constraint equipment_label_code_check check (label_code ~ '^EQ-[0-9A-F]{8}$');

create function private.equipment_label_code() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.label_code := 'EQ-' || upper(encode(extensions.gen_random_bytes(4), 'hex'));
  else
    new.label_code := old.label_code;
  end if;
  return new;
end;
$$;
create trigger equipment_label_code before insert or update on public.equipment
  for each row execute function private.equipment_label_code();
revoke all on function private.equipment_label_code() from public, anon, authenticated;

create table public.run_equipment (
  run_id uuid not null references public.runs (id) on delete restrict,
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  scan_method public.scan_method not null,
  -- The machine's calibration when it was put on the run.
  calibrated boolean not null,
  attached_by uuid not null references public.profiles (id) on delete restrict,
  attached_at timestamptz not null default now(),
  primary key (run_id, equipment_id)
);
create index run_equipment_equipment on public.run_equipment (equipment_id);
create trigger run_equipment_append_only before update or delete on public.run_equipment
  for each row execute function private.refuse_change();
create trigger audit_run_equipment after insert on public.run_equipment
  for each row execute function private.audit_row_change();
alter table public.run_equipment enable row level security;
revoke all on public.run_equipment from anon, authenticated;
grant select on public.run_equipment to authenticated;
create policy run_equipment_select on public.run_equipment for select to authenticated
  using ((select private.is_datafield_staff()) or run_id in (select private.my_run_ids()));

create function public.attach_run_equipment(p_run uuid, p_code text, p_method public.scan_method)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  e public.equipment;
begin
  select * into r from public.runs where id = p_run;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.stage not in ('committed', 'produced') or r.quality_status = 'verified' then
    raise exception 'equipment is put on a run between commitment and verification' using errcode = 'P0001';
  end if;
  select * into e from public.equipment
   where label_code = upper(btrim(coalesce(p_code, ''))) and organization_id = private.run_org(p_run);
  if not found then
    raise exception 'no equipment with code % in your company''s register', upper(btrim(coalesce(p_code, '')))
      using errcode = 'no_data_found';
  end if;
  if e.retired_at is not null then
    raise exception '% is retired', e.name using errcode = 'P0001';
  end if;
  insert into public.run_equipment (run_id, equipment_id, scan_method, calibrated, attached_by)
  values (p_run, e.id, coalesce(p_method, 'typed'), private.equipment_calibrated(e.id), auth.uid())
  on conflict (run_id, equipment_id) do nothing;
  return e.id;
end;
$$;
revoke all on function public.attach_run_equipment(uuid, text, public.scan_method) from public, anon, authenticated;
grant execute on function public.attach_run_equipment(uuid, text, public.scan_method) to authenticated;
