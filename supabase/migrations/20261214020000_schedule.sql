-- M8 Observations and scheduling (database part).
-- Spec: "Statuses" (observation statuses, late limit, missed, unscheduled), "Operator experience"
-- (reminders by email), "Guidelines and progress checklist". Exit: QA-013, QA-014, QA-034.
--
-- * Windows have been computed in the manufacturer's own time zone since M3, on local calendar
--   days, so a window that crosses a daylight-saving change still opens and closes at local
--   midnight (QA-013, now tested).
-- * The worker sweeps the schedule: a scheduled observation still open after its late limit becomes
--   Missed for good, with a flag; later observations stay valid (QA-014). A check after the late
--   limit is recorded as an unscheduled observation and never fills the missed one (QA-034).
-- * Daily reminders: who has work due today or overdue, worked out in their company's time zone,
--   at most one reminder per person per local day. Each attempt is recorded, sent or not.

-- ---------------------------------------------------------------------------
-- Missed observations (QA-014)
-- ---------------------------------------------------------------------------
create function public.sweep_observation_schedule() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
  v_count integer := 0;
begin
  for o in
    update public.observations ob
       set status = 'missed', status_reason = 'Not recorded before the late limit'
     where ob.kind = 'scheduled' and ob.status = 'scheduled' and ob.late_until <= now()
    returning ob.id, ob.run_id, ob.sample_id, ob.day_offset, ob.template_id
  loop
    insert into public.flags (run_id, sample_id, observation_id, kind, detail, risk_weight)
    values (o.run_id, o.sample_id, o.id, 'observation_missed',
            format('Day %s observation missed%s', o.day_offset,
                   case when exists (select 1 from public.observation_templates t
                                      where t.id = o.template_id and t.optional)
                        then ' (optional)' else '' end), 2);
    update public.runs set revision = revision + 1 where id = o.run_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reminders
-- ---------------------------------------------------------------------------
create type public.reminder_status as enum ('sent', 'not_sent');

create table public.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  local_day date not null,
  due_count integer not null check (due_count >= 0),
  overdue_count integer not null check (overdue_count >= 0),
  status public.reminder_status not null,
  detail text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, local_day)
);

-- Who should get a reminder now: people with observations due today or overdue (window passed,
-- late limit not yet), counted in their company's time zone, from 07:00 local time, once a day.
-- A run assigned to someone reminds that person; otherwise every operator of the company.
create function public.due_reminders(p_min_local_hour integer default 7)
returns table (user_id uuid, email text, local_day date, due_count integer, overdue_count integer)
language sql stable
security definer
set search_path = ''
as $$
  with open_obs as (
    select ob.id, ob.window_start, ob.window_end, ob.late_until, r.assigned_to, a.organization_id,
           org.time_zone
      from public.observations ob
      join public.runs r on r.id = ob.run_id
      join public.assignments a on a.id = r.assignment_id
      join public.organizations org on org.id = a.organization_id
      join public.samples s on s.id = ob.sample_id
     where ob.kind = 'scheduled' and ob.status in ('scheduled', 'needs_correction')
       and s.status = 'active' and ob.late_until > now()
       and (ob.window_start at time zone org.time_zone)::date <= (now() at time zone org.time_zone)::date
  ),
  people as (
    select o.id as obs_id, o.window_end, o.time_zone, m.user_id
      from open_obs o
      join public.memberships m on m.organization_id = o.organization_id and m.status = 'active'
      join public.membership_roles mr on mr.membership_id = m.id
     where (o.assigned_to is not null and m.user_id = o.assigned_to)
        or (o.assigned_to is null and mr.role = 'operator')
  )
  select p.user_id, pr.email::text, (now() at time zone min(p.time_zone))::date,
         count(distinct p.obs_id) filter (where p.window_end > now())::integer,
         count(distinct p.obs_id) filter (where p.window_end <= now())::integer
    from people p
    join public.profiles pr on pr.id = p.user_id and pr.is_active
   group by p.user_id, pr.email
  having extract(hour from now() at time zone min(p.time_zone)) >= p_min_local_hour
     and not exists (select 1 from public.reminder_deliveries d
                      where d.user_id = p.user_id
                        and d.local_day = (now() at time zone min(p.time_zone))::date);
$$;

create function public.record_reminder(p_user uuid, p_local_day date, p_due integer, p_overdue integer,
  p_status public.reminder_status, p_detail text) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.reminder_deliveries (user_id, local_day, due_count, overdue_count, status, detail)
  values (p_user, p_local_day, p_due, p_overdue, p_status, left(coalesce(p_detail, ''), 300))
  on conflict (user_id, local_day) do nothing;
$$;

alter table public.reminder_deliveries enable row level security;
revoke all on public.reminder_deliveries from anon, authenticated;
grant select on public.reminder_deliveries to authenticated;
create policy reminder_deliveries_select on public.reminder_deliveries for select to authenticated
  using (user_id = auth.uid() or private.is_datafield_staff());

revoke all on function public.sweep_observation_schedule(), public.due_reminders(integer),
  public.record_reminder(uuid, date, integer, integer, public.reminder_status, text)
  from public, anon, authenticated;
grant execute on function public.sweep_observation_schedule(), public.due_reminders(integer),
  public.record_reminder(uuid, date, integer, integer, public.reminder_status, text)
  to service_role;
