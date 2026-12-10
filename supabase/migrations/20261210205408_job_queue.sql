-- M1.4 Job queue (ADR 0002: a jobs table claimed with FOR UPDATE SKIP LOCKED).
-- Spec: Architecture and background jobs ("every background job has an idempotency key, a retry
-- policy with backoff and a maximum number of attempts, a timeout per job type, a dead-letter
-- state with the error saved, a manual retry button"); Data model > System; EC-58; QA-046.
--
-- The worker calls these functions with the service role. A claim takes a lease that lasts the
-- job's timeout; a crashed worker's lease expires and the job becomes claimable again.
-- Side effects are made idempotent through job_effects: an effect recorded for a job's
-- idempotency key is never performed again by a retry (QA-046).

create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'dead');

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type ~ '^[a-z_]+(\.[a-z_]+)*$'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  idempotency_key text not null unique check (length(idempotency_key) between 1 and 200),
  status public.job_status not null default 'queued',
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 50),
  timeout_seconds integer not null default 300 check (timeout_seconds between 1 and 86400),
  run_after timestamptz not null default now(),
  locked_by text,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((status = 'running') = (locked_by is not null and locked_until is not null))
);
create index jobs_claimable on public.jobs (run_after) where status in ('queued', 'failed');
create index jobs_running_lease on public.jobs (locked_until) where status = 'running';

-- Effects a job has completed, keyed by the job's idempotency key and an effect name.
create table public.job_effects (
  idempotency_key text not null references public.jobs (idempotency_key) on delete cascade,
  effect text not null check (length(effect) between 1 and 200),
  recorded_at timestamptz not null default now(),
  primary key (idempotency_key, effect)
);

-- ---------------------------------------------------------------------------
-- Functions (service role only, except the admin retry)
-- ---------------------------------------------------------------------------

-- Enqueue once: the same idempotency key always returns the same job.
create function public.enqueue_job(
  p_type text,
  p_idempotency_key text,
  p_payload jsonb default '{}'::jsonb,
  p_max_attempts integer default 5,
  p_timeout_seconds integer default 300,
  p_run_after timestamptz default now()
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_id uuid;
begin
  insert into public.jobs (type, idempotency_key, payload, max_attempts, timeout_seconds, run_after)
  values (p_type, p_idempotency_key, coalesce(p_payload, '{}'::jsonb), p_max_attempts,
          p_timeout_seconds, p_run_after)
  on conflict (idempotency_key) do nothing
  returning id into job_id;
  if job_id is null then
    select id into job_id from public.jobs where idempotency_key = p_idempotency_key;
  end if;
  return job_id;
end;
$$;

-- Claim the next due job. Expired leases whose attempts are exhausted are sent to dead first.
create function public.claim_job(p_worker text, p_types text[] default null)
returns setof public.jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed public.jobs;
begin
  update public.jobs
     set status = 'dead', locked_by = null, locked_until = null, finished_at = now(),
         updated_at = now(),
         last_error = coalesce(last_error || E'\n', '') || 'lease expired after final attempt'
   where status = 'running' and locked_until < now() and attempts >= max_attempts;

  select * into claimed
  from public.jobs j
  where ((j.status in ('queued', 'failed') and j.run_after <= now())
         or (j.status = 'running' and j.locked_until < now()))
    and j.attempts < j.max_attempts
    and (p_types is null or j.type = any (p_types))
  order by j.run_after, j.created_at
  for update skip locked
  limit 1;

  if not found then
    return;
  end if;

  update public.jobs
     set status = 'running', attempts = attempts + 1, locked_by = p_worker,
         locked_until = now() + make_interval(secs => timeout_seconds), updated_at = now()
   where id = claimed.id
  returning * into claimed;
  return next claimed;
end;
$$;

-- Only the worker holding a live lease can finish the job.
create function public.complete_job(p_job uuid, p_worker text) returns boolean
language sql
security definer
set search_path = ''
as $$
  with done as (
    update public.jobs
       set status = 'succeeded', locked_by = null, locked_until = null, finished_at = now(),
           updated_at = now()
     where id = p_job and status = 'running' and locked_by = p_worker
    returning 1
  )
  select exists (select 1 from done);
$$;

-- Fail an attempt: retry with exponential backoff (10 s, 20 s, 40 s ... capped at 1 h, ±20 %
-- jitter), or dead-letter after the last attempt.
create function public.fail_job(p_job uuid, p_worker text, p_error text) returns public.job_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  result public.job_status;
begin
  update public.jobs
     set status = case when attempts >= max_attempts then 'dead'::public.job_status
                       else 'failed'::public.job_status end,
         last_error = left(coalesce(p_error, 'unknown error'), 4000),
         run_after = now() + make_interval(
           secs => least(3600, 10 * power(2, greatest(attempts - 1, 0)))
                   * (0.8 + random() * 0.4)),
         finished_at = case when attempts >= max_attempts then now() end,
         locked_by = null, locked_until = null, updated_at = now()
   where id = p_job and status = 'running' and locked_by = p_worker
  returning status into result;
  return result;
end;
$$;

-- Record that an effect happened. Returns false if it had already been recorded.
create function public.record_job_effect(p_job uuid, p_effect text) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  key text;
  inserted integer;
begin
  select idempotency_key into key from public.jobs where id = p_job;
  if key is null then
    raise exception 'unknown job %', p_job using errcode = 'no_data_found';
  end if;
  insert into public.job_effects (idempotency_key, effect) values (key, p_effect)
  on conflict do nothing;
  get diagnostics inserted = row_count;
  return inserted = 1;
end;
$$;

create function public.job_effect_done(p_job uuid, p_effect text) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.job_effects e join public.jobs j on j.idempotency_key = e.idempotency_key
    where j.id = p_job and e.effect = p_effect
  );
$$;

-- Manual retry of a dead job: Datafield admins (admin view) or the server. Audited.
create function public.retry_dead_job(p_job uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  prior public.jobs;
begin
  if not (private.is_datafield_admin() or auth.role() = 'service_role') then
    raise exception 'only Datafield admins can retry jobs' using errcode = 'insufficient_privilege';
  end if;
  select * into prior from public.jobs where id = p_job and status = 'dead' for update;
  if not found then
    return false;
  end if;
  update public.jobs
     set status = 'queued', attempts = 0, run_after = now(), finished_at = null, updated_at = now()
   where id = p_job;
  perform private.audit('jobs.retried', 'jobs', p_job::text, null,
    jsonb_build_object('type', prior.type, 'attempts', prior.attempts,
                       'last_error', prior.last_error));
  return true;
end;
$$;

revoke all on function
  public.enqueue_job(text, text, jsonb, integer, integer, timestamptz),
  public.claim_job(text, text[]),
  public.complete_job(uuid, text),
  public.fail_job(uuid, text, text),
  public.record_job_effect(uuid, text),
  public.job_effect_done(uuid, text),
  public.retry_dead_job(uuid)
from public, anon, authenticated;

grant execute on function
  public.enqueue_job(text, text, jsonb, integer, integer, timestamptz),
  public.claim_job(text, text[]),
  public.complete_job(uuid, text),
  public.fail_job(uuid, text, text),
  public.record_job_effect(uuid, text),
  public.job_effect_done(uuid, text),
  public.retry_dead_job(uuid)
to service_role;

grant execute on function public.retry_dead_job(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Access: Datafield admins can see jobs (stuck and failed list); nobody writes via the API.
-- ---------------------------------------------------------------------------
alter table public.jobs enable row level security;
alter table public.job_effects enable row level security;
revoke all on public.jobs, public.job_effects from anon, authenticated;
grant select on public.jobs to authenticated;

create policy jobs_select_admin on public.jobs for select to authenticated
  using (private.is_datafield_admin());
