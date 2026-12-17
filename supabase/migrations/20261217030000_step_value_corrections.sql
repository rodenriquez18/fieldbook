-- Corrections keep a step value's step and moment (ADR 0009). A corrected value is a new row; it
-- now carries the step record and the server-clock moment of the value it replaces. Only
-- correct_measurement names the value it corrects, for the rest of its own transaction, and the
-- trigger copies the link only from a current value of the same run and field.

create or replace function private.link_measurement_to_step() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_step uuid := nullif(current_setting('fieldbook.step_record', true), '')::uuid;
  v_corrects uuid := nullif(current_setting('fieldbook.corrects', true), '')::uuid;
  rec public.run_step_records;
  old_m public.measurements;
begin
  new.step_record_id := null;
  new.recorded_at := null;
  if v_step is not null then
    select x.* into rec
      from public.run_step_records x
      join public.process_steps s on s.id = x.step_id
      join public.variables v on v.id = new.variable_id and v.key = any (s.variable_keys)
     where x.id = v_step and x.run_id = new.run_id and x.received_at = now() and x.recorded_by = auth.uid();
    if found then
      new.step_record_id := rec.id;
      new.recorded_at := coalesce(coalesce(rec.ended_at, rec.started_at)
                                  - make_interval(secs => rec.device_offset_ms / 1000.0), rec.received_at);
    end if;
  elsif v_corrects is not null then
    select * into old_m from public.measurements
     where id = v_corrects and run_id = new.run_id and variable_id = new.variable_id
       and superseded_by is null;
    if found then
      new.step_record_id := old_m.step_record_id;
      new.recorded_at := old_m.recorded_at;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.link_measurement_to_step() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.correct_measurement(p_measurement uuid, p_entry jsonb, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.measurements;
  r public.runs;
  v_var public.variables;
  v_new uuid;
  v_new_row public.measurements;
  v_was public.data_quality;
begin
  select * into m from public.measurements where id = p_measurement for update;
  if not found or not private.can_record_on_run(m.run_id) then
    raise exception 'measurement not found' using errcode = 'no_data_found';
  end if;
  if m.superseded_by is not null then
    raise exception 'this value was already corrected; correct the latest value' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'give the reason for the correction' using errcode = 'check_violation';
  end if;
  select * into r from public.runs where id = m.run_id for update;
  if r.quality_status not in ('pending_review', 'needs_correction', 'verified') then
    raise exception 'this run is % and can''t be corrected here', r.quality_status using errcode = 'P0001';
  end if;
  select * into v_var from public.variables where id = m.variable_id;
  -- A corrected value keeps the step and the moment it was recorded at (ADR 0009).
  perform set_config('fieldbook.corrects', m.id::text, true);
  v_new := private.record_measurement(m.run_id, v_var, p_entry, m.target_value, m.sample_id, m.observation_id);
  perform set_config('fieldbook.corrects', '', true);
  select * into v_new_row from public.measurements where id = v_new;
  update public.measurements set superseded_by = v_new where id = m.id;

  v_was := r.quality_status;
  update public.runs
     set revision = revision + 1,
         quality_status = 'pending_review',
         expert_status = case when v_was = 'pending_review' then expert_status else 'not_required' end
   where id = r.id
  returning * into r;
  if m.observation_id is not null then
    update public.observations set status = 'submitted' where id = m.observation_id and status = 'needs_correction';
  end if;

  insert into public.revisions (run_id, variable_id, old_measurement_id, new_measurement_id, old_value, new_value,
    reason, actor, run_revision)
  values (r.id, m.variable_id, m.id, v_new, private.measurement_value(m), private.measurement_value(v_new_row),
    btrim(p_reason), auth.uid(), r.revision);

  if v_was = 'verified' then
    insert into public.flags (run_id, sample_id, observation_id, measurement_id, kind, detail, risk_weight)
    values (r.id, m.sample_id, m.observation_id, v_new, 'corrected_after_verification',
            format('%s corrected after verification: %s', v_var.name, btrim(p_reason)), 2);
    -- Paid data is reconciled, never rewritten (spec: Payments > Reconciliation).
    if exists (select 1 from public.payments p where p.assignment_id = r.assignment_id) then
      insert into public.flags (run_id, measurement_id, kind, detail, risk_weight)
      values (r.id, v_new, 'correction_after_payment',
              format('%s corrected after payment: reconcile the payment', v_var.name), 5);
    end if;
  end if;
  return v_new;
end;
$function$;
