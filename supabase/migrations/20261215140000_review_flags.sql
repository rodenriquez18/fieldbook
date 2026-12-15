-- More stage-1 automated flags (spec: Review and verification > Stage 1) and EC-07.
--
-- * Production can be logged up to 3 days back, flagged (EC-07): older times are refused; a log
--   entered more than 6 hours after the production time is flagged as backdated.
-- * "Large gap between capture time and server receipt": a photo that reaches Fieldbook more than
--   24 hours after the device says it was taken is flagged.
-- * "Identical or suspiciously regular value sets across runs (for example always round numbers)":
--   a run whose production values exactly match another run's in the same program is flagged, and
--   so is a run where every non-zero number recorded (at least 5) is a multiple of 5.
--
-- Flags never block anything; they raise the run's risk in the review queue. The thresholds
-- (6 h, 24 h, 5 values) are conservative defaults to calibrate with real data before the pilot.

create function private.add_flag(p_run uuid, p_kind text, p_detail text, p_weight integer,
  p_sample uuid default null, p_observation uuid default null, p_measurement uuid default null) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
  select p_run, p_sample, p_observation, p_measurement, p_kind, p_detail, p_weight
   where not exists (select 1 from public.flags f
                      where f.run_id = p_run and f.kind = p_kind
                        and f.measurement_id is not distinct from p_measurement
                        and f.observation_id is not distinct from p_observation);
$$;

-- EC-07: refuse production times more than 3 days back.
create function private.check_production_time() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.stage = 'produced' and old.stage is distinct from 'produced'
     and new.produced_at < now() - interval '3 days' then
    raise exception 'production time can be at most 3 days back' using errcode = 'check_violation', hint = 'EC-07';
  end if;
  return new;
end;
$$;
create trigger runs_check_production_time before update of stage on public.runs
  for each row execute function private.check_production_time();

-- After production is logged: backdating and identical production values across runs.
create function private.flag_production() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sig text;
  v_match text;
begin
  if new.stage <> 'produced' or old.stage = 'produced' then
    return new;
  end if;
  if new.produced_at < coalesce(new.production_received_at, now()) - interval '6 hours' then
    perform private.add_flag(new.id, 'backdated_production',
      'Logged ' || round(extract(epoch from (coalesce(new.production_received_at, now()) - new.produced_at)) / 3600)
        || ' hours after the production time', 1);
  end if;
  -- Signature of this run's numeric production values (at least 3), by variable.
  select string_agg(m.variable_id::text || '=' || m.value_number::text, ';' order by m.variable_id, m.value_number)
    into v_sig
    from public.measurements m
   where m.run_id = new.id and m.stage in ('setup', 'production') and m.value_number is not null
         and m.superseded_by is null
  having count(*) >= 3;
  if v_sig is null then
    return new;
  end if;
  select r.code into v_match
    from public.runs r
   where r.program_id = new.program_id and r.id <> new.id and r.stage = 'produced'
     and (select string_agg(m.variable_id::text || '=' || m.value_number::text, ';' order by m.variable_id, m.value_number)
            from public.measurements m
           where m.run_id = r.id and m.stage in ('setup', 'production') and m.value_number is not null
                 and m.superseded_by is null) = v_sig
   limit 1;
  if v_match is not null then
    perform private.add_flag(new.id, 'identical_values', 'Production values identical to run ' || v_match, 3);
  end if;
  return new;
end;
$$;
create trigger runs_flag_production after update of stage on public.runs
  for each row execute function private.flag_production();

-- Every non-zero number recorded in the run (at least 5) is a multiple of 5.
create function private.flag_round_values() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
  v_round integer;
begin
  if new.value_number is null then
    return new;
  end if;
  select count(*), count(*) filter (where mod(m.value_number, 5) = 0)
    into v_n, v_round
    from public.measurements m
   where m.run_id = new.run_id and m.value_number is not null and m.value_number <> 0 and m.superseded_by is null;
  if v_n >= 5 and v_round = v_n then
    perform private.add_flag(new.run_id, 'round_values',
      'Every number recorded so far (' || v_n || ') is a multiple of 5', 1);
  end if;
  return new;
end;
$$;
create trigger measurements_flag_round after insert on public.measurements
  for each row execute function private.flag_round_values();

-- A photo that reached Fieldbook more than 24 hours after it was taken.
create function private.flag_late_upload() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'received' and old.status is distinct from 'received' and new.client_captured_at is not null
     and new.received_at - new.client_captured_at > interval '24 hours' then
    perform private.add_flag(new.run_id, 'late_upload',
      'Reached Fieldbook ' || round(extract(epoch from (new.received_at - new.client_captured_at)) / 3600)
        || ' hours after it was taken', 2, new.sample_id, new.observation_id);
  end if;
  return new;
end;
$$;
create trigger evidence_flag_late_upload after update of status on public.evidence
  for each row execute function private.flag_late_upload();

revoke all on function private.add_flag(uuid, text, text, integer, uuid, uuid, uuid),
  private.check_production_time(), private.flag_production(), private.flag_round_values(),
  private.flag_late_upload()
  from public, anon, authenticated;
