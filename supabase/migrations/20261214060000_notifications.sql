-- M10 Slack notifications (spec: Payments > Notifications and payment workflow, approved Dec 10,
-- option A). Slack keeps the team informed; every decision is made inside Fieldbook.
--   Events (production log, check-in, incident, correction, review decision, dispute, expired
--   evidence request, payment) record a notification and queue a worker job. The notification holds
--   codes and counts only (manufacturer, program, run and sample codes, flag count, and for the
--   payments channel the amount) plus the path of a page that needs a login: never photos,
--   measurements, objectives, rates of other companies or personal data (QA-063). The worker posts
--   it; a Slack outage only delays it, never blocks work, and it is never posted twice (QA-064).
--   There is no way to approve anything from Slack: nothing reads from Slack (QA-065).
--   Synthetic programs post only to the demo channel (QA-068). One Slack thread per run.

create type public.notification_channel as enum ('review', 'payments', 'demo');
create type public.notification_status as enum ('pending', 'sent', 'not_configured');

-- Notification payloads carry codes and counts only (QA-063).
create function private.payload_is_codes_only(p jsonb) returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
     and (select coalesce(bool_and(k in ('manufacturer', 'program', 'run', 'sample', 'flags', 'decision',
                                         'amount_minor', 'currency', 'safety_stop')), true)
            from jsonb_object_keys(p) k);
$$;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  channel public.notification_channel not null,
  program_id uuid not null references public.programs (id) on delete restrict,
  run_id uuid references public.runs (id) on delete restrict,
  event text not null check (event ~ '^[a-z_]+$'),
  -- Codes and counts only; keys are limited to this list (QA-063).
  payload jsonb not null check (private.payload_is_codes_only(payload)),
  link_path text not null check (link_path ~ '^/[a-z]+/[0-9a-f-]{36}$'),
  status public.notification_status not null default 'pending',
  slack_channel text,
  slack_ts text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  check (channel <> 'payments' or run_id is null),
  check ((status = 'sent') = (slack_ts is not null))
);
create index notifications_run on public.notifications (run_id);

create table public.slack_threads (
  run_id uuid primary key references public.runs (id) on delete restrict,
  slack_channel text not null,
  thread_ts text not null,
  created_at timestamptz not null default now()
);

-- Record one notification for a run event and queue its delivery. Idempotent per key.
create function private.notify_run(p_key text, p_run uuid, p_event text, p_extra jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_id uuid;
begin
  select r.id, r.code run_code, p.id program_id, p.code program_code, p.program_type, o.code org_code,
         (select count(*) from public.flags f where f.run_id = r.id) flag_count
    into v
    from public.runs r
    join public.programs p on p.id = r.program_id
    left join public.assignments a on a.id = r.assignment_id
    left join public.organizations o on o.id = a.organization_id
   where r.id = p_run;
  if v.id is null then
    return;
  end if;
  insert into public.notifications (idempotency_key, channel, program_id, run_id, event, payload, link_path)
  values (p_key,
          case when v.program_type = 'real' then 'review' else 'demo' end::public.notification_channel,
          v.program_id, v.id, p_event,
          jsonb_strip_nulls(jsonb_build_object('manufacturer', v.org_code, 'program', v.program_code,
            'run', v.run_code, 'flags', v.flag_count) || coalesce(p_extra, '{}')),
          '/review/' || v.id::text)
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.enqueue_job('notify.slack', 'notify.slack:' || v_id::text, jsonb_build_object('notification_id', v_id));
  end if;
end;
$$;

create function private.on_run_produced() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.stage = 'committed' and new.stage = 'produced' then
    perform private.notify_run('run:' || new.id::text || ':produced', new.id, 'production_logged');
  end if;
  return null;
end;
$$;
create trigger runs_notify_produced after update of stage on public.runs
  for each row execute function private.on_run_produced();

create function private.on_observation_submitted() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
    perform private.notify_run('observation:' || new.id::text || ':' || coalesce(new.submitted_at::text, now()::text),
      new.run_id, case when new.kind = 'unscheduled' then 'unscheduled_check' else 'check_in' end,
      jsonb_build_object('sample', (select code from public.samples where id = new.sample_id)));
  end if;
  return null;
end;
$$;
create trigger observations_notify_submitted after insert or update of status on public.observations
  for each row execute function private.on_observation_submitted();

create function private.on_incident() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify_run('incident:' || new.id::text, new.run_id, 'incident',
    jsonb_build_object('safety_stop', new.safety_stop));
  return null;
end;
$$;
create trigger incidents_notify after insert on public.incidents
  for each row execute function private.on_incident();

create function private.on_revision() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify_run('revision:' || new.id::text, new.run_id, 'correction');
  return null;
end;
$$;
create trigger revisions_notify after insert on public.revisions
  for each row execute function private.on_revision();

create function private.on_review() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify_run('review:' || new.id::text, new.run_id,
    case new.stage when 'expert' then 'expert_decision' else 'review_decision' end,
    jsonb_build_object('decision', new.decision));
  return null;
end;
$$;
create trigger reviews_notify after insert on public.reviews
  for each row execute function private.on_review();

create function private.on_dispute() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.notify_run('dispute:' || new.id::text, new.run_id, 'dispute_opened');
  return null;
end;
$$;
create trigger disputes_notify after insert on public.disputes
  for each row execute function private.on_dispute();

create function private.on_evidence_request_expired() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'expired' and old.status = 'requested' then
    perform private.notify_run('evidence_request:' || new.id::text || ':expired', new.run_id, 'evidence_request_expired',
      jsonb_build_object('sample', (select code from public.samples where id = new.sample_id)));
  end if;
  return null;
end;
$$;
create trigger evidence_requests_notify after update of status on public.evidence_requests
  for each row execute function private.on_evidence_request_expired();

-- Payments (real programs only, by construction): the payments channel carries the amount.
create function private.on_payment() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.notifications (idempotency_key, channel, program_id, event, payload, link_path)
  select 'payment:' || new.id::text, 'payments', new.program_id, 'payment_approved',
         jsonb_build_object('manufacturer', o.code, 'program', p.code,
                            'amount_minor', new.amount_minor, 'currency', new.currency),
         '/payments/' || new.assignment_id::text
    from public.programs p
    join public.assignments a on a.id = new.assignment_id
    join public.organizations o on o.id = a.organization_id
   where p.id = new.program_id
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform public.enqueue_job('notify.slack', 'notify.slack:' || v_id::text, jsonb_build_object('notification_id', v_id));
  end if;
  return null;
end;
$$;
create trigger payments_notify after insert on public.payments
  for each row execute function private.on_payment();

-- Worker only: what to post, and where the run's thread is.
create function public.notification_to_post(p_notification uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', n.id, 'channel', n.channel, 'event', n.event, 'payload', n.payload,
           'link_path', n.link_path, 'status', n.status,
           'thread_channel', t.slack_channel, 'thread_ts', t.thread_ts)
    from public.notifications n left join public.slack_threads t on t.run_id = n.run_id
   where n.id = p_notification;
$$;

-- Worker only: record the delivery; the first post for a run starts its thread.
create function public.record_notification(p_notification uuid, p_status public.notification_status,
  p_slack_channel text default null, p_slack_ts text default null) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.notifications;
begin
  select * into n from public.notifications where id = p_notification for update;
  if not found then
    raise exception 'notification not found' using errcode = 'no_data_found';
  end if;
  if n.status = 'sent' then
    return;
  end if;
  update public.notifications set status = p_status, slack_channel = p_slack_channel, slack_ts = p_slack_ts,
         sent_at = case when p_status = 'sent' then now() end
   where id = p_notification;
  if p_status = 'sent' and n.run_id is not null then
    insert into public.slack_threads (run_id, slack_channel, thread_ts)
    values (n.run_id, p_slack_channel, p_slack_ts)
    on conflict (run_id) do nothing;
  end if;
end;
$$;

alter table public.notifications enable row level security;
alter table public.slack_threads enable row level security;
revoke all on public.notifications, public.slack_threads from anon, authenticated;
grant select on public.notifications to authenticated;
-- Datafield staff can see what was sent; the Slack thread map stays with the worker.
create policy notifications_select on public.notifications for select to authenticated
  using (private.is_datafield_staff());

revoke all on function private.payload_is_codes_only(jsonb), private.notify_run(text, uuid, text, jsonb), private.on_run_produced(),
  private.on_observation_submitted(), private.on_incident(), private.on_revision(), private.on_review(),
  private.on_dispute(), private.on_evidence_request_expired(), private.on_payment(),
  public.notification_to_post(uuid), public.record_notification(uuid, public.notification_status, text, text)
  from public, anon, authenticated;
grant execute on function public.notification_to_post(uuid),
  public.record_notification(uuid, public.notification_status, text, text) to service_role;
