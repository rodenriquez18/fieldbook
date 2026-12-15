-- Equipment register (spec: Measurements and instruments > "Each entry has a model, serial number
-- and calibration records (date, certificate file, due date)"). Adds the serial number and an
-- uploaded certificate file per calibration record (until now the certificate was a reference).

alter table public.equipment
  add column serial_number text not null default '' check (length(serial_number) <= 100);

create or replace function public.save_equipment(p_org uuid, p_id uuid, p jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.is_org_manager(p_org) or private.is_designer()) then
    raise exception 'only the company owner, a supervisor or a Datafield designer edits equipment'
      using errcode = 'insufficient_privilege';
  end if;
  if p_id is null then
    insert into public.equipment (organization_id, name, model, serial_number, capacity, precision,
      calibration_certificate, calibration_valid_until, created_by)
    values (p_org, btrim(p ->> 'name'), coalesce(btrim(p ->> 'model'), ''), coalesce(btrim(p ->> 'serial_number'), ''),
      coalesce(btrim(p ->> 'capacity'), ''), coalesce(btrim(p ->> 'precision'), ''),
      coalesce(btrim(p ->> 'calibration_certificate'), ''), nullif(p ->> 'calibration_valid_until', '')::date, auth.uid())
    returning id into v_id;
  else
    update public.equipment set
      name = coalesce(btrim(p ->> 'name'), name), model = coalesce(btrim(p ->> 'model'), model),
      serial_number = coalesce(btrim(p ->> 'serial_number'), serial_number),
      capacity = coalesce(btrim(p ->> 'capacity'), capacity), precision = coalesce(btrim(p ->> 'precision'), precision),
      calibration_certificate = coalesce(btrim(p ->> 'calibration_certificate'), calibration_certificate),
      calibration_valid_until = case when p ? 'calibration_valid_until'
                                     then nullif(p ->> 'calibration_valid_until', '')::date
                                     else calibration_valid_until end,
      retired_at = case when (p ->> 'retired')::boolean then coalesce(retired_at, now()) else retired_at end,
      updated_at = now()
     where id = p_id and organization_id = p_org
    returning id into v_id;
    if v_id is null then
      raise exception 'equipment not found' using errcode = 'no_data_found';
    end if;
  end if;
  return v_id;
end;
$$;

-- Certificate files: private bucket; registered, uploaded straight to storage, then confirmed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calibration-certificates', 'calibration-certificates', false, 20971520,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

alter table public.calibrations
  add column certificate_path text unique,
  add column certificate_file_name text,
  add column certificate_sha256 text check (certificate_sha256 is null or certificate_sha256 ~ '^[0-9a-f]{64}$'),
  add column certificate_byte_size bigint check (certificate_byte_size is null or certificate_byte_size between 1 and 20971520),
  add column certificate_received_at timestamptz,
  add constraint calibrations_certificate_file check (certificate_received_at is null or certificate_path is not null);

-- Calibration records stay append-only, except that the certificate file can be attached once:
-- only the certificate_* columns may change, and only before the file is confirmed.
drop trigger calibrations_append_only on public.calibrations;
create function private.calibrations_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.certificate_received_at is not null
     or (new.id, new.equipment_id, new.calibrated_on, new.valid_until, new.certificate, new.recorded_by, new.created_at)
        is distinct from
        (old.id, old.equipment_id, old.calibrated_on, old.valid_until, old.certificate, old.recorded_by, old.created_at) then
    raise exception 'calibrations is append-only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger calibrations_append_only before update or delete on public.calibrations
  for each row execute function private.calibrations_guard();

-- Who may attach the certificate: the company's manager or a designer, while none is confirmed yet.
create function private.calibration_for_upload(p_calibration uuid) returns public.calibrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.calibrations;
  v_org uuid;
begin
  select cal.* into c from public.calibrations cal where cal.id = p_calibration for update;
  select e.organization_id into v_org from public.equipment e where e.id = c.equipment_id;
  if c.id is null or not (private.is_org_manager(v_org) or private.is_designer()) then
    raise exception 'calibration not found' using errcode = 'no_data_found';
  end if;
  if c.certificate_received_at is not null then
    raise exception 'this calibration already has its certificate file' using errcode = 'P0001';
  end if;
  return c;
end;
$$;

create function public.register_calibration_certificate(p_calibration uuid, p_file_name text, p_mime_type text,
  p_byte_size bigint, p_sha256 text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.calibrations := private.calibration_for_upload(p_calibration);
  v_path text := c.equipment_id::text || '/' || gen_random_uuid()::text;
begin
  if p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png') then
    raise exception 'upload a PDF, JPEG or PNG' using errcode = 'check_violation';
  end if;
  update public.calibrations
     set certificate_path = v_path, certificate_file_name = left(btrim(coalesce(p_file_name, 'certificate')), 200),
         certificate_sha256 = lower(p_sha256), certificate_byte_size = p_byte_size
   where id = c.id;
  return v_path;
end;
$$;

create function public.confirm_calibration_certificate(p_calibration uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.calibrations := private.calibration_for_upload(p_calibration);
  v_size bigint;
begin
  if c.certificate_path is null then
    raise exception 'no certificate file registered' using errcode = 'P0001';
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'calibration-certificates' and o.name = c.certificate_path;
  if v_size is null or v_size <> c.certificate_byte_size then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  update public.calibrations set certificate_received_at = now() where id = c.id;
  return now();
end;
$$;

revoke all on function private.calibration_for_upload(uuid), private.calibrations_guard(),
  public.register_calibration_certificate(uuid, text, text, bigint, text),
  public.confirm_calibration_certificate(uuid)
  from public, anon, authenticated;
grant execute on function public.register_calibration_certificate(uuid, text, text, bigint, text),
  public.confirm_calibration_certificate(uuid) to authenticated;
