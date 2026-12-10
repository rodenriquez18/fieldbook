# 0002: Job queue: a `jobs` table with `FOR UPDATE SKIP LOCKED`

- **Status:** Accepted (Rod, Dec 9, 2026: option B)
- **Spec:** "Architecture and background jobs" (every background job has...); "Data model" >
  System (`jobs`); EC-58; QA-046, QA-064

## Context

Long work runs in the worker: evidence derivatives, Claude reviews, video frames, instrument
parsing, Drive copies, archive restore tests, reminder emails, Slack notifications and dataset
builds. The spec requires, for every job: an idempotency key, retries with backoff, a maximum
number of attempts, a timeout per job type, a dead-letter state with the saved error, a manual
retry in the admin view, and a list of stuck and failed jobs. Its data model already names a
`jobs` table with "a unique idempotency key, attempts, timeout and dead-letter state".

## Options considered

- **A. pgmq / Supabase Queues.** Built in, with visibility timeouts and archiving. Idempotency
  keys, dead letter, per-type timeouts, manual retry and the admin view would still have to be
  built on top, and its message tables don't match the spec's `jobs` table.
- **B. A `jobs` table claimed with `FOR UPDATE SKIP LOCKED`.** (chosen)
- **C. Both:** `jobs` as the record plus pgmq for delivery. Two sources of truth.

## Decision

Option B. The shape below is the plan for M1 issue 4; the migration, its RLS and pgTAP tests are
reviewed in that PR, which may refine names but not the guarantees.

- `jobs`: `id`, `type`, `payload jsonb`, `idempotency_key text unique not null`,
  `status` (`queued` · `running` · `succeeded` · `failed` · `dead`), `attempts`, `max_attempts`,
  `run_after`, `locked_by`, `locked_until` (lease = per-type timeout), `last_error`,
  `created_at`, `updated_at`, `finished_at`, and an `is_synthetic` marker where relevant.
- **Enqueue** is `insert ... on conflict (idempotency_key) do nothing`, so enqueuing twice is one job.
- **Claim:** one transaction selects the oldest due row
  `where status in ('queued','failed') and run_after <= now()` or an expired `running` lease,
  `for update skip locked limit 1`, then marks it `running` with a lease and increments `attempts`.
- **Finish:** `succeeded`, or `failed` with `run_after = now() + backoff(attempts)` (exponential
  with jitter), or `dead` once `attempts = max_attempts`, with `last_error` saved.
- **Timeouts:** an expired lease makes the job claimable again; the worker also aborts its own
  work at the lease deadline.
- **Manual retry:** a security-definer function, callable only by admins, that moves a `dead`
  job back to `queued` and writes an audit event.
- **RLS:** no access for manufacturer roles; read-only for Datafield admins (admin view);
  writes only through the worker's connection and audited functions.

### Side effects and QA-046

A database lease cannot make an external side effect exactly-once on its own. Each job type
therefore makes its effect idempotent at the destination: it checks or records the effect under
the job's idempotency key before or as part of performing it (for example, a `notifications` row
with a unique key before posting to Slack, storage object paths derived from the key, Drive files
looked up by an app property before creating). QA-046 is tested per job type by crashing the
worker after the side effect and before acknowledging, then asserting the retry doesn't repeat it.

## Consequences

- About 100 lines of claim, backoff and lease code, unit-tested against a local database.
- One table serves the queue, the admin list of stuck and failed jobs, and the audit trail.
- Polling interval and batch size are tuned when real job volumes exist.
- ~~The worker needs a direct Postgres connection (`SUPABASE_DB_URL`).~~ See the update below.

## Update, Dec 10, 2026 (implemented in M1.4)

The worker calls the queue's SQL functions (`enqueue_job`, `claim_job`, `complete_job`,
`fail_job`, `record_job_effect`, `job_effect_done`) through the Supabase client with the service
role, instead of holding a direct Postgres connection. The functions run as one transaction each,
so `FOR UPDATE SKIP LOCKED` and the lease behave exactly as designed. This avoids a second database
library and the database-password secret (`SUPABASE_DB_URL` is no longer needed), and works over
IPv4 without the connection pooler. Side effects use `ctx.once(effect, fn)` in the worker, backed by
`job_effects`: an effect recorded for a job's idempotency key is skipped on retry (QA-046,
tested end to end in `apps/worker/src/queue.integration.test.ts`).
