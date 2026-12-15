-- Equipment register, part 1 (decision 0006, Ben's compliance hub): who owns each machine, the
-- Tenkara-approved equipment list, maintenance logs and each machine's processing constraints.
--
-- * Ownership: partner-owned equipment is kept by the manufacturer (they log maintenance);
--   Tenkara-owned equipment placed at a partner is maintained by Tenkara (only staff log it, and
--   only staff can mark a machine Tenkara-owned).
-- * Approved list: a Tenkara catalogue of models it accepts; a machine can be linked to an entry.
-- * Constraints: limits a machine works within (e.g. batch size, temperature), shown with the
--   targets so nobody plans a run the machine can't do.
-- Manuals and IQ/OQ/PQ documents follow in the next migration.

create type public.equipment_owner as enum ('partner', 'tenkara');

create table public.approved_equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  model text not null default '' check (length(model) <= 200),
  notes text not null default '' check (length(notes) <= 2000),
  retired_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create trigger audit_approved_equipment after insert or update on public.approved_equipment
  for each row execute function private.audit_row_change();

alter table public.equipment
  add column owner public.equipment_owner not null default 'partner',
  add column approved_equipment_id uuid references public.approved_equipment (id) on delete restrict;

create table public.equipment_constraints (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  parameter text not null check (length(btrim(parameter)) between 1 and 120),
  unit text not null default '' check (length(unit) <= 40),
  min_value numeric,
  max_value numeric,
  note text not null default '' check (length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (min_value is not null or max_value is not null or length(btrim(note)) > 0),
  check (min_value is null or max_value is null or min_value <= max_value)
);
create index equipment_constraints_equipment on public.equipment_constraints (equipment_id);
create trigger audit_equipment_constraints after insert or update or delete on public.equipment_constraints
  for each row execute function private.audit_row_change();

create type public.maintenance_kind as enum ('preventive', 'repair', 'inspection', 'cleaning');
create table public.maintenance_logs (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  performed_on date not null,
  kind public.maintenance_kind not null,
  description text not null check (length(btrim(description)) between 1 and 2000),
  performed_by text not null default '' check (length(performed_by) <= 200),
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  recorded_at timestamptz not null default now()
);
create index maintenance_logs_equipment on public.maintenance_logs (equipment_id, performed_on desc);
create trigger maintenance_logs_append_only before update or delete on public.maintenance_logs
  for each row execute function private.refuse_change();
create trigger audit_maintenance_logs after insert on public.maintenance_logs
  for each row execute function private.audit_row_change();

alter table public.approved_equipment enable row level security;
alter table public.equipment_constraints enable row level security;
alter table public.maintenance_logs enable row level security;
create policy approved_equipment_select on public.approved_equipment for select to authenticated using (true);
create policy equipment_constraints_select on public.equipment_constraints for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id
                  and (private.is_datafield_staff() or private.is_member_of(e.organization_id))));
create policy maintenance_logs_select on public.maintenance_logs for select to authenticated
  using (exists (select 1 from public.equipment e where e.id = equipment_id
                  and (private.is_datafield_staff() or private.is_member_of(e.organization_id))));
revoke all on public.approved_equipment, public.equipment_constraints, public.maintenance_logs from anon, authenticated;
grant select on public.approved_equipment, public.equipment_constraints, public.maintenance_logs to authenticated;

-- Who may edit a machine's register entries: its company's owner or supervisor, or a designer.
create function private.can_edit_equipment(p_equipment uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.equipment e where e.id = p_equipment
                  and (private.is_org_manager(e.organization_id) or private.is_designer()));
$$;

create function public.save_approved_equipment(p_id uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara designers or admins keep the approved equipment list' using errcode = 'insufficient_privilege';
  end if;
  if p_id is null then
    insert into public.approved_equipment (name, model, notes)
    values (btrim(p ->> 'name'), coalesce(btrim(p ->> 'model'), ''), coalesce(btrim(p ->> 'notes'), ''))
    returning id into v_id;
  else
    update public.approved_equipment set
      name = coalesce(btrim(p ->> 'name'), name), model = coalesce(btrim(p ->> 'model'), model),
      notes = coalesce(btrim(p ->> 'notes'), notes),
      retired_at = case when (p ->> 'retired')::boolean then coalesce(retired_at, now()) else retired_at end
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'approved equipment not found' using errcode = 'no_data_found';
    end if;
  end if;
  return v_id;
end;
$$;

-- Ownership (staff only) and the approved-list link (company managers or staff).
create function public.set_equipment_register(p_equipment uuid, p_owner public.equipment_owner,
  p_approved uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.equipment;
begin
  select * into e from public.equipment where id = p_equipment;
  if e.id is null or not private.can_edit_equipment(p_equipment) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  if p_owner is distinct from e.owner and not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'only Tenkara records who owns a machine' using errcode = 'insufficient_privilege';
  end if;
  if p_approved is not null and not exists (select 1 from public.approved_equipment a
                                             where a.id = p_approved and a.retired_at is null) then
    raise exception 'choose a model from the approved list' using errcode = 'check_violation';
  end if;
  update public.equipment set owner = coalesce(p_owner, owner), approved_equipment_id = p_approved, updated_at = now()
   where id = p_equipment;
end;
$$;

create function public.add_equipment_constraint(p_equipment uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.can_edit_equipment(p_equipment) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  insert into public.equipment_constraints (equipment_id, parameter, unit, min_value, max_value, note)
  values (p_equipment, btrim(p ->> 'parameter'), coalesce(btrim(p ->> 'unit'), ''),
    nullif(p ->> 'min_value', '')::numeric, nullif(p ->> 'max_value', '')::numeric, coalesce(btrim(p ->> 'note'), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.remove_equipment_constraint(p_constraint uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_equipment uuid;
begin
  select equipment_id into v_equipment from public.equipment_constraints where id = p_constraint;
  if v_equipment is null or not private.can_edit_equipment(v_equipment) then
    raise exception 'constraint not found' using errcode = 'no_data_found';
  end if;
  delete from public.equipment_constraints where id = p_constraint;
end;
$$;

-- Partner-owned machines: the company's managers or staff log maintenance. Tenkara-owned: staff only.
create function public.record_maintenance(p_equipment uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.equipment;
  v_id uuid;
  v_on date := nullif(p ->> 'performed_on', '')::date;
begin
  select * into e from public.equipment where id = p_equipment;
  if e.id is null or not private.can_edit_equipment(p_equipment) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  if e.owner = 'tenkara' and not (private.is_designer() or private.is_datafield_admin()) then
    raise exception 'Tenkara maintains its own equipment; ask your program manager' using errcode = 'insufficient_privilege';
  end if;
  if v_on is null or v_on > current_date then
    raise exception 'give the date the work was done (not in the future)' using errcode = 'check_violation';
  end if;
  insert into public.maintenance_logs (equipment_id, performed_on, kind, description, performed_by, recorded_by)
  values (p_equipment, v_on, (p ->> 'kind')::public.maintenance_kind, btrim(p ->> 'description'),
    coalesce(btrim(p ->> 'performed_by'), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function private.can_edit_equipment(uuid), public.save_approved_equipment(uuid, jsonb),
  public.set_equipment_register(uuid, public.equipment_owner, uuid), public.add_equipment_constraint(uuid, jsonb),
  public.remove_equipment_constraint(uuid), public.record_maintenance(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_approved_equipment(uuid, jsonb),
  public.set_equipment_register(uuid, public.equipment_owner, uuid), public.add_equipment_constraint(uuid, jsonb),
  public.remove_equipment_constraint(uuid), public.record_maintenance(uuid, jsonb) to authenticated;
