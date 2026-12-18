-- The phone's clock gap on every photo, check-in and production log (ADR 0009, Sam's protocol: one
-- clock for the whole run). Steps already keep it (record_run_step); this does the same for the
-- other field records, so a reviewer can line up a photo or a check-in with the steps and the
-- sensor readings, and see when a phone's clock was off.
--
-- The app sends the device's clock at the moment of sending in the `x-device-now` request header
-- (never the time the record was made: an offline record is sent later). The database keeps the
-- gap, device minus server, in milliseconds, set once when the record is received. Records sent
-- without the header (older app versions, the worker) keep no gap: null, never a guess.

create function private.request_device_offset_ms()
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_raw text;
  v_at timestamptz;
begin
  v_raw := nullif(current_setting('request.headers', true), '')::json ->> 'x-device-now';
  if v_raw is null or length(v_raw) > 40 then
    return null;
  end if;
  begin
    v_at := v_raw::timestamptz;
  exception when others then
    return null;
  end;
  return greatest(-2000000000, least(2000000000,
    round(extract(epoch from (v_at - now())) * 1000)))::integer;
end;
$$;
revoke all on function private.request_device_offset_ms() from public, anon, authenticated;

alter table public.evidence add column device_offset_ms integer;
alter table public.observations add column device_offset_ms integer;
alter table public.runs add column production_device_offset_ms integer;
-- runs is read column by column (see the early close and production review migrations).
grant select (production_device_offset_ms) on public.runs to authenticated;
comment on column public.evidence.device_offset_ms is
  'Device clock minus server clock (ms) when the photo was registered; null if not sent.';
comment on column public.observations.device_offset_ms is
  'Device clock minus server clock (ms) when the check-in was submitted; null if not sent.';
comment on column public.runs.production_device_offset_ms is
  'Device clock minus server clock (ms) when production was logged; null if not sent.';

-- Photos: set on insert, never changed after.
create function private.stamp_evidence_clock()
returns trigger
language plpgsql
-- As the owner: the worker and service jobs write these tables too, and can't call private functions.
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.device_offset_ms := private.request_device_offset_ms();
  else
    new.device_offset_ms := old.device_offset_ms;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_evidence_clock() from public, anon, authenticated;
create trigger evidence_device_clock before insert or update on public.evidence
  for each row execute function private.stamp_evidence_clock();

-- Check-ins: set when submitted (a scheduled one is updated, an unscheduled one inserted).
create function private.stamp_observation_clock()
returns trigger
language plpgsql
-- As the owner: the worker and service jobs write these tables too, and can't call private functions.
security definer
set search_path = ''
as $$
begin
  if new.submitted_at is not null
     and (tg_op = 'INSERT' or old.submitted_at is distinct from new.submitted_at) then
    new.device_offset_ms := private.request_device_offset_ms();
  elsif tg_op = 'UPDATE' then
    new.device_offset_ms := old.device_offset_ms;
  else
    new.device_offset_ms := null;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_observation_clock() from public, anon, authenticated;
create trigger observations_device_clock before insert or update on public.observations
  for each row execute function private.stamp_observation_clock();

-- Production log: set when production is received.
create function private.stamp_production_clock()
returns trigger
language plpgsql
-- As the owner: the worker and service jobs write these tables too, and can't call private functions.
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.production_received_at is not null
     and old.production_received_at is distinct from new.production_received_at then
    new.production_device_offset_ms := private.request_device_offset_ms();
  elsif tg_op = 'UPDATE' then
    new.production_device_offset_ms := old.production_device_offset_ms;
  else
    new.production_device_offset_ms := null;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_production_clock() from public, anon, authenticated;
create trigger runs_device_clock before insert or update on public.runs
  for each row execute function private.stamp_production_clock();
