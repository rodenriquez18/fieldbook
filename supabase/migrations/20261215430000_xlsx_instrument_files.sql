-- Excel instrument files (spec: Measurements and instrument data: "a CSV or log export from a mixer,
-- data logger or PLC"; many loggers export .xlsx). The worker reads the first worksheet of an .xlsx
-- like a CSV (jobs/xlsx.ts). The stored original keeps its real extension and is never modified.

update storage.buckets
   set allowed_mime_types = array['text/csv', 'text/plain', 'text/tab-separated-values', 'application/vnd.ms-excel',
                                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
 where id = 'instrument-files';

create or replace function public.register_instrument_file(p_run uuid, p_request_id uuid, p_equipment uuid,
  p_file_name text, p_mime_type text, p_byte_size bigint, p_sha256 text)
  returns table (id uuid, storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.runs;
  f public.instrument_files;
  v_org uuid;
begin
  if p_request_id is null then
    raise exception 'request id required' using errcode = 'check_violation';
  end if;
  select * into f from public.instrument_files where request_id = p_request_id;
  if found then
    if f.uploaded_by is distinct from auth.uid() then
      raise exception 'request id already used' using errcode = 'unique_violation';
    end if;
    return query select f.id, f.storage_path;
    return;
  end if;
  select * into r from public.runs where runs.id = p_run;
  if not found or not private.can_record_on_run(p_run) then
    raise exception 'run not found' using errcode = 'no_data_found';
  end if;
  if r.stage not in ('committed', 'produced') then
    raise exception 'this run is % and can''t take instrument files', r.stage using errcode = 'P0001';
  end if;
  select a.organization_id into v_org from public.assignments a where a.id = r.assignment_id;
  if not exists (select 1 from public.equipment e where e.id = p_equipment and e.organization_id = v_org
                    and e.retired_at is null) then
    raise exception 'choose an instrument from this company''s equipment register' using errcode = 'check_violation';
  end if;
  if p_mime_type is null or p_mime_type not in ('text/csv', 'text/plain', 'text/tab-separated-values', 'application/vnd.ms-excel',
                                                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') then
    raise exception 'upload a CSV, text or Excel (.xlsx) export from the instrument' using errcode = 'check_violation';
  end if;
  insert into public.instrument_files (run_id, equipment_id, storage_path, file_name, mime_type, byte_size,
    sha256, request_id, uploaded_by)
  values (p_run, p_equipment, p_run::text || '/' || gen_random_uuid()::text
      || case when p_mime_type like 'application/vnd.openxmlformats%' then '.xlsx' else '.csv' end,
    left(btrim(coalesce(p_file_name, 'instrument.csv')), 200), p_mime_type, p_byte_size, lower(p_sha256),
    p_request_id, auth.uid())
  returning * into f;
  return query select f.id, f.storage_path;
end;
$$;

-- The worker needs the file's type to choose the reader.
create or replace function public.instrument_parse_context(p_file uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'storage_path', f.storage_path, 'sha256', f.sha256, 'status', f.status, 'mime_type', f.mime_type,
    -- Times without an offset in the file are read in the company's time zone.
    'time_zone', (select o.time_zone from public.equipment e join public.organizations o on o.id = e.organization_id
                   where e.id = f.equipment_id),
    'mapping', (select jsonb_build_object('time_column', m.time_column, 'columns', m.columns)
                  from public.instrument_mappings m
                 where m.program_id = r.program_id and m.equipment_id = f.equipment_id))
    from public.instrument_files f join public.runs r on r.id = f.run_id
   where f.id = p_file;
$$;
