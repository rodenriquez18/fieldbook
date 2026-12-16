import { hostname } from 'node:os';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseAppEnvironment, SPEC_VERSION } from '@fieldbook/domain';
import { aiReviewHandler } from './jobs/ai-review.js';
import { driveConfigFromEnv, googleDrive, type DriveClient } from './drive/client.js';
import { driveCopyHandler, storageArchiveHandler, storageTick } from './jobs/drive.js';
import { evidenceHandler } from './jobs/evidence.js';
import { instrumentHandler } from './jobs/instrument.js';
import { digestTick, notifyHandler } from './jobs/notify.js';
import { noticeEmailHandler } from './jobs/notice-email.js';
import { releaseHandler } from './jobs/release.js';
import { releaseRebuildHandler } from './jobs/release-v2.js';
import { scheduleTick } from './jobs/schedule.js';
import { supabaseQueue } from './queue.js';
import { runLoop, type Handlers } from './runner.js';
import { captureWorkerError, initWorkerSentry } from './sentry.js';

/**
 * Worker entry point. Validates its environment, starts error reporting (off without
 * SENTRY_DSN), then runs the job loop (ADR 0002). Job handlers are registered by the
 * milestones that need them (M3: evidence derivatives and dataset builds).
 */
/** The Drive client, or null when Drive isn't configured (or its key is unreadable). */
export function makeDrive(env: NodeJS.ProcessEnv): DriveClient | null {
  try {
    const config = driveConfigFromEnv(env);
    return config ? googleDrive(config) : null;
  } catch (e) {
    console.error('Google Drive disabled:', e instanceof Error ? e.message : e);
    return null;
  }
}

export function makeHandlers(db: SupabaseClient, env: NodeJS.ProcessEnv = {}): Handlers {
  const drive = makeDrive(env);
  return {
    'drive.copy': driveCopyHandler(db, drive),
    'storage.archive': storageArchiveHandler(db, drive),
    'evidence.process': evidenceHandler(db, env),
    'evidence.ai_review': aiReviewHandler(db, env),
    'instrument.parse': instrumentHandler(db),
    'notify.slack': notifyHandler(db, env),
    'notify.email': noticeEmailHandler(db, env),
    'release.build': releaseHandler(db),
    'release.rebuild': releaseRebuildHandler(db),
  };
}

export function describeWorker(env: NodeJS.ProcessEnv): string {
  const appEnv = parseAppEnvironment(env.APP_ENV);
  return `fieldbook-worker ready (env=${appEnv}, spec=${SPEC_VERSION})`;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export async function main(env: NodeJS.ProcessEnv): Promise<void> {
  console.info(describeWorker(env));
  initWorkerSentry(env);
  const db = createClient(required(env, 'SUPABASE_URL'), required(env, 'SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const worker = `${hostname()}:${process.pid}`;
  const stop = new AbortController();
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => stop.abort());
  // The schedule tick: missed observations and daily reminders (M8). Idempotent, so a missed or
  // repeated tick is harmless.
  const tick = () =>
    scheduleTick(db, env).then(
      (r) => {
        if (r.missed || r.reminders || r.calibrations || r.evidenceRequests)
          console.info(
            `schedule: ${r.missed} missed, ${r.reminders} reminders, ${r.calibrations} expired calibrations, ${r.evidenceRequests} expired evidence requests`,
          );
      },
      (e: unknown) => {
        console.error('schedule tick failed', e instanceof Error ? e.message : e);
        captureWorkerError(e);
      },
    );
  // Drive copies and archiving (M13): retry unproven copies, queue due archive attempts.
  const driveConfigured = makeDrive(env) !== null;
  const storage = () =>
    storageTick(db, driveConfigured).then(
      (r) => {
        if (r.requeued || r.archives)
          console.info(`storage: ${r.requeued} copies retried, ${r.archives} archive attempts`);
      },
      (e: unknown) => {
        console.error('storage tick failed', e instanceof Error ? e.message : e);
        captureWorkerError(e);
      },
    );
  // The optional daily Slack digest (off unless SLACK_DAILY_DIGEST is set).
  const digest = () =>
    digestTick(db, env).then(
      (n) => {
        if (n) console.info(`digest: ${n} programs`);
      },
      (e: unknown) => {
        console.error('digest tick failed', e instanceof Error ? e.message : e);
        captureWorkerError(e);
      },
    );
  void tick();
  void storage();
  void digest();
  const ticker = setInterval(
    () => {
      void tick();
      void storage();
    },
    Number(env.SCHEDULE_TICK_MS ?? 10 * 60 * 1000),
  );
  stop.signal.addEventListener('abort', () => clearInterval(ticker));
  await runLoop(supabaseQueue(db), makeHandlers(db, env), {
    worker,
    // 2 s after work, backing off to 30 s while the queue stays empty: an idle worker polls about
    // 3,000 times a day instead of 43,000 (database work and cost), and new work waits 30 s at most.
    pollIntervalMs: Number(env.WORKER_POLL_INTERVAL_MS ?? 2000),
    maxIdleMs: Number(env.WORKER_MAX_IDLE_MS ?? 30_000),
    signal: stop.signal,
    onOutcome: (o) => {
      if (o.kind === 'idle') return;
      console.info(`job ${o.job.type} ${o.job.id}: ${o.kind}`);
      // A dead-lettered job needs a person; report it (no payload: it may hold personal data).
      if (o.kind === 'dead') captureWorkerError(new Error(`job ${o.job.type} dead: ${o.error}`));
    },
    onError: (e) => {
      console.error('worker loop error', e instanceof Error ? e.message : e);
      captureWorkerError(e);
    },
  });
  console.info('fieldbook-worker stopped');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.env).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
