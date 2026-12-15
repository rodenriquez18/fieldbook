-- Optional daily Slack digest (spec: Payments > Notifications and payment workflow: "There is one
-- Slack thread per run, later events reply in it, and an optional daily digest").
--
-- One message per program per day on that program's channel (review for real programs, demo for
-- synthetic ones): submissions in the last 24 hours and runs waiting for review, as counts with a
-- login link, never content (QA-063). The worker queues it only when SLACK_DAILY_DIGEST is set.

-- Counts are allowed in payloads ("codes and counts only"): two new count keys for the digest.
create or replace function private.payload_is_codes_only(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
     and (select coalesce(bool_and(k in ('manufacturer', 'program', 'run', 'sample', 'flags', 'decision',
                                         'amount_minor', 'currency', 'safety_stop',
                                         'submissions', 'awaiting_review')), true)
            from jsonb_object_keys(p) k)
     and (select coalesce(bool_and(jsonb_typeof(p -> k) = 'number'), true)
            from unnest(array['flags', 'amount_minor', 'submissions', 'awaiting_review']) k where p ? k);
$$;

-- Queue today's digest for every program with activity. Idempotent per program and UTC day.
create function public.queue_daily_digest() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_id uuid;
  n integer := 0;
  v_day text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
begin
  for v in
    select p.id, p.code, p.program_type,
           (select count(*) from public.observations o join public.runs r on r.id = o.run_id
             where r.program_id = p.id and o.submitted_at > now() - interval '1 day')
         + (select count(*) from public.runs r
             where r.program_id = p.id and r.produced_at > now() - interval '1 day')
         + (select count(*) from public.incidents i join public.runs r on r.id = i.run_id
             where r.program_id = p.id and i.reported_at > now() - interval '1 day') as submissions,
           (select count(*) from public.runs r
             where r.program_id = p.id and (r.quality_status = 'pending_review' or r.expert_status = 'pending')) as awaiting
      from public.programs p
     where p.status <> 'closed'
  loop
    if v.submissions = 0 and v.awaiting = 0 then
      continue;
    end if;
    insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
    values ('daily_digest:' || v.id::text || ':' || v_day,
            case when v.program_type = 'real' then 'review' else 'demo' end::public.notification_channel,
            v.id, 'daily_digest',
            jsonb_build_object('program', v.code, 'submissions', v.submissions, 'awaiting_review', v.awaiting),
            '/programs/' || v.id::text)
    on conflict (idempotency_key) do nothing
    returning id into v_id;
    if v_id is not null then
      perform public.enqueue_job('notify.slack', 'notify.slack:' || v_id::text, jsonb_build_object('notification_id', v_id));
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke all on function public.queue_daily_digest() from public, anon, authenticated;
grant execute on function public.queue_daily_digest() to service_role;
