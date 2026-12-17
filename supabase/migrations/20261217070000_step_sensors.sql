-- Sensor readings at each step, on one clock (Sam's protocol: "check if the operator's hand squeeze
-- call matches what the sensors show"; "one shared clock across phone, sensors, and cameras";
-- ADR 0009). Phase 1: logger files, not live feeds.
-- * An instrument file can carry its logger's clock offset (logger minus true time, in seconds),
--   noted by the company at the equipment check. Readings stay as uploaded; the offset is applied
--   when they are read against the run's steps. Changing it is audited, bumps the run's revision and
--   is refused once the run is verified.
-- * step_sensor_summary(run): for each recorded step and each sensor series, the readings during
--   the step (count, min, max, mean) and the reading nearest the moment the step finished (for an
--   untimed step such as a judgment call, the moment of the call), within 5 minutes.

alter table public.instrument_files
  add column clock_offset_s numeric not null default 0 check (abs(clock_offset_s) <= 86400);

create function public.set_instrument_clock_offset(p_file uuid, p_seconds numeric) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.instrument_files;
  r public.runs;
begin
  select * into f from public.instrument_files where id = p_file for update;
  if not found or not private.can_record_on_run(f.run_id) then
    raise exception 'instrument file not found' using errcode = 'no_data_found';
  end if;
  if p_seconds is null or abs(p_seconds) > 86400 then
    raise exception 'the logger''s clock offset is at most a day either way' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = f.run_id for update;
  if r.quality_status = 'verified' then
    raise exception 'this run is verified: its sensor times can''t change' using errcode = 'P0001';
  end if;
  if f.clock_offset_s = p_seconds then
    return;
  end if;
  update public.instrument_files set clock_offset_s = p_seconds where id = p_file;
  insert into public.audit_log (actor_id, organization_id, action, entity_type, entity_id, details)
  values (auth.uid(), private.run_org(r.id), 'instrument_file.clock_offset', 'instrument_file', p_file::text,
          jsonb_build_object('from_s', f.clock_offset_s, 'to_s', p_seconds));
  update public.runs set revision = revision + 1 where id = r.id and r.stage = 'produced';
end;
$$;
revoke all on function public.set_instrument_clock_offset(uuid, numeric) from public, anon, authenticated;
grant execute on function public.set_instrument_clock_offset(uuid, numeric) to authenticated;

create function public.step_sensor_summary(p_run uuid)
returns table (step_number integer, step_title text, variable_key text, variable_name text, unit text,
               reading_count integer, min_value numeric, max_value numeric, mean_value numeric,
               value_at_end numeric, seconds_from_end numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with steps as (
    select ps.step_number, ps.title,
           coalesce(x.started_at, x.ended_at) - make_interval(secs => x.device_offset_ms / 1000.0) as t0,
           coalesce(x.ended_at, x.started_at) - make_interval(secs => x.device_offset_ms / 1000.0) as t1
      from public.run_step_records x
      join public.process_steps ps on ps.id = x.step_id
     where x.run_id = p_run
       -- The run's readers, and the worker building a release (service key).
       and (private.can_read_run(p_run) or (select auth.role()) = 'service_role')
       and coalesce(x.ended_at, x.started_at) is not null
  ), series as (
    select ms.id, v.key, v.name, ms.unit, coalesce(f.clock_offset_s, 0) as offset_s
      from public.measurement_series ms
      join public.variables v on v.id = ms.variable_id
      left join public.instrument_files f on f.id = ms.instrument_file_id
     where ms.run_id = p_run
       and (private.can_read_run(p_run) or (select auth.role()) = 'service_role')
  )
  select s.step_number, s.title, se.key, se.name, se.unit,
         w.n, w.lo, w.hi, round(w.mean, 6),
         near.value, round(near.gap, 3)
    from steps s
   cross join series se
   cross join lateral (
     select count(*)::int as n, min(r.value) as lo, max(r.value) as hi, avg(r.value) as mean
       from public.readings r
      where r.series_id = se.id
        and r.read_at - make_interval(secs => se.offset_s) between s.t0 and s.t1
   ) w
    left join lateral (
     select r.value,
            abs(extract(epoch from (r.read_at - make_interval(secs => se.offset_s) - s.t1))) as gap
       from public.readings r
      where r.series_id = se.id
        and r.read_at - make_interval(secs => se.offset_s) between s.t1 - interval '5 minutes'
                                                               and s.t1 + interval '5 minutes'
      order by gap
      limit 1
   ) near on true
   where w.n > 0 or near.value is not null
   order by s.step_number, se.key;
$$;
revoke all on function public.step_sensor_summary(uuid) from public, anon, authenticated;
grant execute on function public.step_sensor_summary(uuid) to authenticated, service_role;
