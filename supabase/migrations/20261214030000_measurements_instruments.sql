-- M9 Measurements and instruments (spec: Measurements and instrument data; Re-qualification).
--   Calibration records per piece of equipment. A measurement names the instrument it was taken
--   with; one taken with an instrument whose calibration has expired is accepted and flagged.
--   Instrument and time-series files (CSV or log exports) are uploaded with a run. On first use per
--   instrument a designer maps its columns to protocol variables; the mapping is kept. The worker
--   parses the file into timestamped readings, keeps the original unchanged, and Fieldbook
--   summarises each series (min, max, mean, time outside tolerance) and flags excursions (QA-028).
--   When a calibration expires the qualification item reopens, new runs pause and affected
--   measurements are flagged (QA-047, EC-46).

-- ---------------------------------------------------------------------------
-- Calibration records
-- ---------------------------------------------------------------------------
create table public.calibrations (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  calibrated_on date not null,
  valid_until date not null,
  certificate text not null check (length(btrim(certificate)) > 0),
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (valid_until >= calibrated_on)
);
create index calibrations_equipment on public.calibrations (equipment_id, valid_until desc);
create trigger calibrations_append_only before update or delete on public.calibrations
  for each row execute function private.refuse_change();
create trigger audit_calibrations after insert on public.calibrations
  for each row execute function private.audit_row_change();

-- The calibration date the expiry sweep has already handled, so a sweep acts once per expiry.
alter table public.equipment add column expiry_handled_for date;

-- Is this instrument calibrated today? (certificate on file and in date)
create function private.equipment_calibrated(p_equipment uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select e.calibration_valid_until >= current_date and length(btrim(e.calibration_certificate)) > 0
                     from public.equipment e where e.id = p_equipment), false);
$$;

create function private.calibration_detail(p_equipment uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when e.calibration_valid_until is null or length(btrim(e.calibration_certificate)) = 0
              then format('%s has no calibration record', e.name)
              else format('%s calibration expired %s', e.name, e.calibration_valid_until) end
    from public.equipment e where e.id = p_equipment;
$$;

create function public.record_calibration(p_equipment uuid, p_calibrated_on date, p_valid_until date,
  p_certificate text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eq public.equipment;
  v_id uuid;
begin
  select * into v_eq from public.equipment where id = p_equipment for update;
  if not found or not (private.is_org_manager(v_eq.organization_id) or private.is_designer()) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  if v_eq.retired_at is not null then
    raise exception 'this equipment is retired' using errcode = 'P0001';
  end if;
  if p_calibrated_on is null or p_valid_until is null or p_calibrated_on > current_date then
    raise exception 'give the calibration date (not in the future) and the date it is due again'
      using errcode = 'check_violation';
  end if;
  insert into public.calibrations (equipment_id, calibrated_on, valid_until, certificate, recorded_by)
  values (p_equipment, p_calibrated_on, p_valid_until, btrim(coalesce(p_certificate, '')), auth.uid())
  returning id into v_id;
  -- The register shows the latest certificate; the equipment trigger re-checks qualifications.
  update public.equipment e
     set calibration_certificate = c.certificate, calibration_valid_until = c.valid_until, updated_at = now()
    from (select certificate, valid_until from public.calibrations
           where equipment_id = p_equipment order by valid_until desc, created_at desc limit 1) c
   where e.id = p_equipment;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Measurements name their instrument
-- ---------------------------------------------------------------------------
alter table public.measurements
  add column equipment_id uuid references public.equipment (id) on delete restrict,
  -- Whether the instrument was calibrated when the value was received (null: no instrument named).
  add column equipment_calibrated boolean,
  add column method text not null default '',
  add constraint measurements_equipment_calibrated check ((equipment_id is null) = (equipment_calibrated is null));
create index measurements_equipment on public.measurements (equipment_id) where equipment_id is not null;

-- A value entry may carry the instrument it was read from: {"value": 25, "equipment_id": "..."}.
-- The protocol can require an instrument for a variable (config.requires_equipment).
create or replace function private.record_measurement(p_run uuid, p_var public.variables, p_entry jsonb,
  p_target numeric, p_sample uuid, p_observation uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_note text := btrim(coalesce(p_entry ->> 'note', ''));
  v_outside boolean := false;
  v_id uuid;
  v_equipment uuid;
  v_calibrated boolean;
begin
  select * into v from private.parse_value(p_var, p_entry);
  if p_target is not null and p_var.tolerance is not null and v.v_number is not null then
    v_outside := abs(v.v_number - p_target) > p_var.tolerance;
  end if;
  if (v.out_of_range or v_outside) and v_note = '' then
    raise exception '% needs a short note: %', p_var.name,
      case when v_outside then 'the actual differs from the target' else 'the value is outside the expected range' end
      using errcode = 'check_violation', hint = case when v_outside then 'QA-006' else 'QA-007' end;
  end if;

  if nullif(p_entry ->> 'equipment_id', '') is not null then
    select e.id into v_equipment
      from public.equipment e
      join public.runs r on r.id = p_run
      join public.assignments a on a.id = r.assignment_id
     where e.id = (p_entry ->> 'equipment_id')::uuid and e.organization_id = a.organization_id
       and e.retired_at is null;
    if v_equipment is null then
      raise exception 'the instrument for % is not in this company''s equipment register', p_var.name
        using errcode = 'check_violation';
    end if;
    v_calibrated := private.equipment_calibrated(v_equipment);
  elsif coalesce((p_var.config ->> 'requires_equipment')::boolean, false) then
    raise exception '% needs the instrument it was measured with', p_var.name using errcode = 'check_violation';
  end if;

  insert into public.measurements (run_id, sample_id, observation_id, variable_id, stage, target_value,
    value_number, value_boolean, value_text, value_json, unit, entered_value, entered_unit,
    out_of_expected_range, outside_tolerance, note, recorded_by, equipment_id, equipment_calibrated)
  values (p_run, p_sample, p_observation, p_var.id, p_var.stage, p_target,
    v.v_number, v.v_boolean, v.v_text, v.v_json, p_var.unit, v.entered_value, v.entered_unit,
    v.out_of_range, v_outside, v_note, auth.uid(), v_equipment, v_calibrated)
  returning id into v_id;
  if v_outside then
    insert into public.deviations (run_id, measurement_id, variable_id, target_value, actual_value, tolerance, note)
    values (p_run, v_id, p_var.id, p_target, v.v_number, p_var.tolerance, v_note);
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, v_id, 'deviation_beyond_tolerance',
            format('%s: target %s, actual %s %s', p_var.name, p_target, v.v_number, coalesce(p_var.unit, '')), 2);
  end if;
  if v.out_of_range then
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, v_id, 'outside_expected_range',
            format('%s: %s %s', p_var.name, v.v_number, coalesce(p_var.unit, '')), 1);
  end if;
  -- Accepted and flagged (spec: equipment register).
  if v_calibrated is false then
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (p_run, p_sample, p_observation, v_id, 'calibration_expired',
            format('%s: %s', p_var.name, private.calibration_detail(v_equipment)), 2);
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Instrument files, column mappings, series and readings
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('instrument-files', 'instrument-files', false, 20971520,
        array['text/csv', 'text/plain', 'text/tab-separated-values', 'application/vnd.ms-excel'])
on conflict (id) do nothing;

create type public.instrument_file_status as enum ('pending_upload', 'received', 'needs_mapping', 'parsed', 'failed');

create table public.instrument_files (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  -- Random, never guessable: {run id}/{random uuid}.csv
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 200),
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 20971520),
  -- Declared by the device; the worker recomputes it from the stored original.
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  sha256_verified_at timestamptz,
  request_id uuid not null unique,
  uploaded_by uuid references public.profiles (id) on delete set null,
  status public.instrument_file_status not null default 'pending_upload',
  status_detail text not null default '',
  received_at timestamptz,
  parsed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'pending_upload') = (received_at is null)),
  check ((status = 'parsed') = (parsed_at is not null))
);
create index instrument_files_run on public.instrument_files (run_id);
create trigger instrument_files_no_delete before delete on public.instrument_files
  for each row execute function private.refuse_change();

-- How one instrument's export maps onto a program's variables (saved for next time).
create table public.instrument_mappings (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete restrict,
  equipment_id uuid not null references public.equipment (id) on delete restrict,
  time_column text not null check (length(btrim(time_column)) > 0),
  -- [{"column": "Temp (C)", "variable_key": "temp"}, ...]
  columns jsonb not null check (jsonb_typeof(columns) = 'array' and jsonb_array_length(columns) between 1 and 20),
  saved_by uuid references public.profiles (id) on delete set null,
  saved_at timestamptz not null default now(),
  unique (program_id, equipment_id)
);
create trigger audit_instrument_mappings after insert or update on public.instrument_mappings
  for each row execute function private.audit_row_change();

create table public.measurement_series (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete restrict,
  variable_id uuid not null references public.variables (id) on delete restrict,
  instrument_file_id uuid references public.instrument_files (id) on delete restrict,
  equipment_id uuid references public.equipment (id) on delete restrict,
  equipment_calibrated boolean,
  -- Live sensor feeds come later; the shape already allows them.
  source text not null default 'instrument_file' check (source in ('instrument_file', 'live_feed')),
  unit text,
  target_value numeric,
  tolerance numeric,
  reading_count integer not null check (reading_count > 0),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  min_value numeric not null,
  max_value numeric not null,
  mean_value numeric not null,
  -- Null when the variable has no target and tolerance to compare against.
  seconds_outside_tolerance numeric,
  peak_deviation numeric,
  created_at timestamptz not null default now(),
  check (ended_at >= started_at),
  check (source <> 'instrument_file' or instrument_file_id is not null),
  unique (instrument_file_id, variable_id)
);
create index measurement_series_run on public.measurement_series (run_id);

create table public.readings (
  series_id uuid not null references public.measurement_series (id) on delete restrict,
  read_at timestamptz not null,
  value numeric not null,
  primary key (series_id, read_at)
);
create trigger measurement_series_append_only before update or delete on public.measurement_series
  for each row execute function private.refuse_change();
create trigger readings_append_only before update or delete on public.readings
  for each row execute function private.refuse_change();

alter table public.flags add column series_id uuid references public.measurement_series (id) on delete restrict;

-- The operator registers a file before uploading it; the upload goes to the returned path.
create function public.register_instrument_file(p_run uuid, p_request_id uuid, p_equipment uuid,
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
  if p_mime_type is null or p_mime_type not in ('text/csv', 'text/plain', 'text/tab-separated-values', 'application/vnd.ms-excel') then
    raise exception 'upload a CSV or text export from the instrument' using errcode = 'check_violation';
  end if;
  insert into public.instrument_files (run_id, equipment_id, storage_path, file_name, mime_type, byte_size,
    sha256, request_id, uploaded_by)
  values (p_run, p_equipment, p_run::text || '/' || gen_random_uuid()::text || '.csv',
    left(btrim(coalesce(p_file_name, 'instrument.csv')), 200), p_mime_type, p_byte_size, lower(p_sha256),
    p_request_id, auth.uid())
  returning * into f;
  return query select f.id, f.storage_path;
end;
$$;

create function public.confirm_instrument_file(p_file uuid) returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.instrument_files;
  v_size bigint;
begin
  select * into f from public.instrument_files where id = p_file for update;
  if not found or not private.can_record_on_run(f.run_id) then
    raise exception 'instrument file not found' using errcode = 'no_data_found';
  end if;
  if f.status <> 'pending_upload' then
    return f.received_at;
  end if;
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'instrument-files' and o.name = f.storage_path;
  if v_size is null then
    raise exception 'the file has not arrived yet' using errcode = 'P0001';
  end if;
  if v_size <> f.byte_size then
    raise exception 'the stored file size does not match the upload' using errcode = 'P0001';
  end if;
  update public.instrument_files set status = 'received', received_at = now() where id = p_file;
  perform public.enqueue_job('instrument.parse', 'instrument.parse:' || p_file::text || ':1',
                             jsonb_build_object('instrument_file_id', p_file));
  update public.runs set revision = revision + 1 where id = f.run_id;
  return now();
end;
$$;

-- A designer maps an instrument's columns to the program's numeric variables. Files waiting for a
-- mapping are parsed again.
create function public.save_instrument_mapping(p_program uuid, p_equipment uuid, p_time_column text,
  p_columns jsonb) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  c jsonb;
  f record;
begin
  if not private.is_designer() then
    raise exception 'only Datafield designers map instrument columns' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.equipment where id = p_equipment) then
    raise exception 'equipment not found' using errcode = 'no_data_found';
  end if;
  if jsonb_typeof(coalesce(p_columns, 'null')) <> 'array' or jsonb_array_length(p_columns) = 0 then
    raise exception 'map at least one column to a variable' using errcode = 'check_violation';
  end if;
  for c in select * from jsonb_array_elements(p_columns) loop
    if length(btrim(coalesce(c ->> 'column', ''))) = 0 or btrim(c ->> 'column') = btrim(p_time_column) then
      raise exception 'each mapped column needs a name different from the time column' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.variables v join public.protocol_versions pv on pv.id = v.protocol_version_id
                    where pv.program_id = p_program and v.key = c ->> 'variable_key'
                      and v.data_type::text in ('number', 'integer')) then
      raise exception 'column % must map to a numeric variable of this program', c ->> 'column'
        using errcode = 'check_violation';
    end if;
  end loop;
  insert into public.instrument_mappings (program_id, equipment_id, time_column, columns, saved_by)
  values (p_program, p_equipment, btrim(p_time_column),
          (select jsonb_agg(jsonb_build_object('column', btrim(x ->> 'column'), 'variable_key', x ->> 'variable_key'))
             from jsonb_array_elements(p_columns) x), auth.uid())
  on conflict (program_id, equipment_id) do update
    set time_column = excluded.time_column, columns = excluded.columns,
        saved_by = excluded.saved_by, saved_at = now()
  returning id into v_id;
  for f in
    select i.id from public.instrument_files i join public.runs r on r.id = i.run_id
     where i.equipment_id = p_equipment and r.program_id = p_program and i.status in ('needs_mapping', 'failed')
  loop
    update public.instrument_files set status = 'received', status_detail = '' where id = f.id;
    perform public.enqueue_job('instrument.parse', 'instrument.parse:' || f.id::text || ':' || gen_random_uuid()::text,
                               jsonb_build_object('instrument_file_id', f.id));
  end loop;
  return v_id;
end;
$$;

-- Worker only: what it needs to parse one file (storage path, mapping, variables).
create function public.instrument_parse_context(p_file uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'storage_path', f.storage_path, 'sha256', f.sha256, 'status', f.status,
    -- Times without an offset in the file are read in the company's time zone.
    'time_zone', (select o.time_zone from public.equipment e join public.organizations o on o.id = e.organization_id
                   where e.id = f.equipment_id),
    'mapping', (select jsonb_build_object('time_column', m.time_column, 'columns', m.columns)
                  from public.instrument_mappings m
                 where m.program_id = r.program_id and m.equipment_id = f.equipment_id))
    from public.instrument_files f join public.runs r on r.id = f.run_id
   where f.id = p_file;
$$;

-- Worker only: store the outcome of parsing. p_result is one of
--   {"status": "needs_mapping", "columns": ["Time", "Temp (C)"]}
--   {"status": "failed", "detail": "..."}
--   {"status": "parsed", "series": [{"variable_key": "temp", "readings": [["2026-...Z", 25.1], ...]}]}
-- Each series is summarised here and checked against the run's target and the variable's tolerance.
create function public.record_instrument_parse(p_file uuid, p_sha256 text, p_result jsonb) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.instrument_files;
  r public.runs;
  s jsonb;
  v_var public.variables;
  v_target numeric;
  v_series uuid;
  v_calibrated boolean;
  v_sum record;
  v_n integer := 0;
begin
  select * into f from public.instrument_files where id = p_file for update;
  if not found then
    raise exception 'instrument file not found' using errcode = 'no_data_found';
  end if;
  if f.status = 'parsed' then
    return 0;
  end if;
  if f.status = 'pending_upload' then
    raise exception 'the file has not been received' using errcode = 'P0001';
  end if;
  select * into r from public.runs where id = f.run_id;
  if p_sha256 is distinct from f.sha256 then
    update public.instrument_files set status = 'failed', sha256_verified_at = null,
           status_detail = 'The stored file does not match the checksum recorded at upload' where id = p_file;
    insert into public.flags (run_id, kind, detail, risk_weight)
    values (f.run_id, 'checksum_mismatch', format('Instrument file %s: checksum mismatch', f.file_name), 5);
    return 0;
  end if;
  update public.instrument_files set sha256_verified_at = coalesce(sha256_verified_at, now()) where id = p_file;

  case p_result ->> 'status'
    when 'needs_mapping' then
      update public.instrument_files set status = 'needs_mapping',
             status_detail = left('Columns found: ' || coalesce((select string_agg(x, ', ')
                                    from jsonb_array_elements_text(p_result -> 'columns') x), ''), 500)
       where id = p_file;
      return 0;
    when 'failed' then
      update public.instrument_files set status = 'failed',
             status_detail = left(coalesce(nullif(btrim(p_result ->> 'detail'), ''), 'The file could not be read'), 500)
       where id = p_file;
      return 0;
    when 'parsed' then
      null;
    else
      raise exception 'unknown parse status' using errcode = 'check_violation';
  end case;

  v_calibrated := private.equipment_calibrated(f.equipment_id);
  for s in select * from jsonb_array_elements(coalesce(p_result -> 'series', '[]')) loop
    select * into v_var from public.variables
     where protocol_version_id = r.protocol_version_id and key = s ->> 'variable_key';
    if not found then
      raise exception 'variable % is not in this run''s protocol', s ->> 'variable_key' using errcode = 'check_violation';
    end if;
    continue when jsonb_array_length(coalesce(s -> 'readings', '[]')) = 0;
    select coalesce((dc.targets ->> v_var.key)::numeric, v_var.target) into v_target
      from public.design_conditions dc where dc.id = r.design_condition_id;
    v_target := coalesce(v_target, v_var.target);

    -- Summary, including time outside tolerance: each reading outside the band counts until the
    -- next reading. Null when there is no target and tolerance to compare against.
    with rd as (
      select distinct on ((x ->> 0)::timestamptz) (x ->> 0)::timestamptz t, (x ->> 1)::numeric val
        from jsonb_array_elements(s -> 'readings') x order by (x ->> 0)::timestamptz
    ), nx as (
      select t, val, coalesce(lead(t) over (order by t), t) next_t,
             v_target is not null and v_var.tolerance is not null and abs(val - v_target) > v_var.tolerance outside
        from rd
    )
    select count(*) n, min(t) t0, max(t) t1, min(val) lo, max(val) hi, round(avg(val), 4) mean,
           case when v_target is not null and v_var.tolerance is not null
                then coalesce(sum(extract(epoch from (next_t - t))) filter (where outside), 0) end secs,
           case when v_target is not null then max(abs(val - v_target)) end peak,
           (array_agg(val order by abs(val - coalesce(v_target, val)) desc))[1] peak_value,
           bool_or(outside) any_outside
      into v_sum from nx;

    insert into public.measurement_series (run_id, variable_id, instrument_file_id, equipment_id, equipment_calibrated,
      unit, target_value, tolerance, reading_count, started_at, ended_at, min_value, max_value, mean_value,
      seconds_outside_tolerance, peak_deviation)
    values (r.id, v_var.id, p_file, f.equipment_id, v_calibrated, v_var.unit, v_target, v_var.tolerance,
      v_sum.n, v_sum.t0, v_sum.t1, v_sum.lo, v_sum.hi, v_sum.mean, v_sum.secs, v_sum.peak)
    returning id into v_series;
    insert into public.readings (series_id, read_at, value)
    select distinct on ((x ->> 0)::timestamptz) v_series, (x ->> 0)::timestamptz, (x ->> 1)::numeric
      from jsonb_array_elements(s -> 'readings') x order by (x ->> 0)::timestamptz;
    v_n := v_n + 1;

    if v_sum.any_outside then
      insert into public.flags (run_id, series_id, kind, detail, risk_weight)
      values (r.id, v_series, 'instrument_excursion',
              format('%s outside %s ± %s %s for %s (peak %s %s) in %s', v_var.name, v_target, v_var.tolerance,
                     coalesce(v_var.unit, ''),
                     case when v_sum.secs >= 60 then round(v_sum.secs / 60.0, 1) || ' min'
                          else round(v_sum.secs) || ' s' end,
                     v_sum.peak_value, coalesce(v_var.unit, ''), f.file_name), 3);
    end if;
    if not v_calibrated then
      insert into public.flags (run_id, series_id, kind, detail, risk_weight)
      values (r.id, v_series, 'calibration_expired',
              format('%s series: %s', v_var.name, private.calibration_detail(f.equipment_id)), 2);
    end if;
  end loop;
  update public.instrument_files set status = 'parsed', parsed_at = now(),
         status_detail = format('%s series', v_n) where id = p_file;
  update public.runs set revision = revision + 1 where id = r.id;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Re-qualification when a calibration expires (QA-047, EC-46)
-- ---------------------------------------------------------------------------
-- Worker only, on the schedule tick: for each instrument whose calibration expired and hasn't been
-- handled, re-check the company's qualifications (the calibration item reopens, so new runs pause)
-- and flag measurements and series taken with it after the expiry.
create function public.sweep_calibrations() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.equipment;
  v_n integer := 0;
begin
  for e in
    select * from public.equipment
     where retired_at is null and calibration_valid_until is not null
       and calibration_valid_until < current_date
       and expiry_handled_for is distinct from calibration_valid_until
     for update skip locked
  loop
    perform private.evaluate_org_qualifications(e.organization_id);
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    select m.run_id, m.sample_id, m.observation_id, m.id, 'calibration_expired',
           format('%s: %s', v.name, private.calibration_detail(e.id)), 2
      from public.measurements m join public.variables v on v.id = m.variable_id
     where m.equipment_id = e.id and m.received_at::date > e.calibration_valid_until
       and not exists (select 1 from public.flags fl where fl.measurement_id = m.id and fl.kind = 'calibration_expired');
    insert into public.flags (run_id, series_id, kind, detail, risk_weight)
    select ms.run_id, ms.id, 'calibration_expired',
           format('%s series: %s', v.name, private.calibration_detail(e.id)), 2
      from public.measurement_series ms join public.variables v on v.id = ms.variable_id
     where ms.equipment_id = e.id and ms.ended_at::date > e.calibration_valid_until
       and not exists (select 1 from public.flags fl where fl.series_id = ms.id and fl.kind = 'calibration_expired');
    update public.equipment set expiry_handled_for = e.calibration_valid_until where id = e.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- New runs pause while the qualification is not passed: production can't start on a committed run.
create function private.require_passed_qualification() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.stage = 'committed' and new.stage = 'produced' and exists (
       select 1 from public.assignments a join public.program_qualifications q on q.id = a.qualification_id
        where a.id = new.assignment_id and q.status <> 'passed') then
    raise exception 'new runs are paused until the qualification passes again (for example, a calibration expired)'
      using errcode = 'P0001', hint = 'QA-047';
  end if;
  return new;
end;
$$;
create trigger runs_require_passed_qualification before update of stage on public.runs
  for each row execute function private.require_passed_qualification();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.calibrations enable row level security;
alter table public.instrument_files enable row level security;
alter table public.instrument_mappings enable row level security;
alter table public.measurement_series enable row level security;
alter table public.readings enable row level security;
revoke all on public.calibrations, public.instrument_files, public.instrument_mappings,
  public.measurement_series, public.readings from anon, authenticated;
grant select on public.calibrations, public.instrument_files, public.instrument_mappings,
  public.measurement_series, public.readings to authenticated;

create policy calibrations_select on public.calibrations for select to authenticated
  using (private.is_datafield_staff() or exists (
    select 1 from public.equipment e where e.id = calibrations.equipment_id and private.is_member_of(e.organization_id)));
create policy instrument_files_select on public.instrument_files for select to authenticated
  using (private.can_read_run(run_id));
create policy instrument_mappings_select on public.instrument_mappings for select to authenticated
  using (private.is_datafield_staff());
create policy measurement_series_select on public.measurement_series for select to authenticated
  using (private.can_read_run(run_id));
create policy readings_select on public.readings for select to authenticated
  using (exists (select 1 from public.measurement_series ms
                  where ms.id = readings.series_id and private.can_read_run(ms.run_id)));

revoke all on function private.equipment_calibrated(uuid), private.calibration_detail(uuid),
  private.require_passed_qualification(),
  public.record_calibration(uuid, date, date, text),
  public.register_instrument_file(uuid, uuid, uuid, text, text, bigint, text),
  public.confirm_instrument_file(uuid), public.save_instrument_mapping(uuid, uuid, text, jsonb),
  public.instrument_parse_context(uuid), public.record_instrument_parse(uuid, text, jsonb),
  public.sweep_calibrations()
  from public, anon, authenticated;
grant execute on function public.record_calibration(uuid, date, date, text),
  public.register_instrument_file(uuid, uuid, uuid, text, text, bigint, text),
  public.confirm_instrument_file(uuid), public.save_instrument_mapping(uuid, uuid, text, jsonb)
  to authenticated;
grant execute on function public.instrument_parse_context(uuid), public.record_instrument_parse(uuid, text, jsonb),
  public.sweep_calibrations()
  to service_role;
