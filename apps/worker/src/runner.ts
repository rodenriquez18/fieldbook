import type { Job, QueueClient } from './queue.js';

export interface JobContext {
  readonly job: Job;
  /** Aborted when the job's timeout is reached; long work must stop when it fires. */
  readonly signal: AbortSignal;
  /**
   * Perform a side effect at most once per job idempotency key (QA-046). If a previous attempt
   * already recorded this effect, `fn` is skipped. The effect is recorded after `fn` succeeds, so
   * `fn` must itself be idempotent at its destination for the narrow window between doing and
   * recording (ADR 0002).
   */
  once(effect: string, fn: () => Promise<void>): Promise<'done' | 'skipped'>;
}

export type JobHandler = (ctx: JobContext) => Promise<void>;
export type Handlers = Readonly<Record<string, JobHandler>>;

export type RunOutcome =
  | { kind: 'idle' }
  | { kind: 'succeeded'; job: Job }
  | { kind: 'failed' | 'dead'; job: Job; error: string }
  | { kind: 'lost_lease'; job: Job };

class JobTimeoutError extends Error {
  constructor(seconds: number) {
    super(`job timed out after ${seconds}s`);
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Claim one job and run it to success or failure. Never throws for handler errors. */
export async function runOnce(
  queue: QueueClient,
  handlers: Handlers,
  worker: string,
): Promise<RunOutcome> {
  const job = await queue.claim(worker, Object.keys(handlers));
  if (!job) return { kind: 'idle' };

  const handler = handlers[job.type];
  const controller = new AbortController();
  const ctx: JobContext = {
    job,
    signal: controller.signal,
    async once(effect, fn) {
      if (await queue.effectDone(job.id, effect)) return 'skipped';
      await fn();
      await queue.recordEffect(job.id, effect);
      return 'done';
    },
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    if (!handler) throw new Error(`no handler for job type ${job.type}`);
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Record the timeout before signalling, so a handler that stops cleanly on abort
        // is still a failed attempt, never a success.
        timedOut = true;
        reject(new JobTimeoutError(job.timeout_seconds));
        controller.abort();
      }, job.timeout_seconds * 1000);
    });
    await Promise.race([handler(ctx), timeout]);
    if (timedOut) throw new JobTimeoutError(job.timeout_seconds);
  } catch (e) {
    const error = errorMessage(e);
    const result = await queue.fail(job.id, worker, error);
    if (result === null) return { kind: 'lost_lease', job };
    return { kind: result, job, error };
  } finally {
    clearTimeout(timer);
  }

  const completed = await queue.complete(job.id, worker);
  return completed ? { kind: 'succeeded', job } : { kind: 'lost_lease', job };
}

export interface LoopOptions {
  readonly worker: string;
  /** The wait after an empty poll; it doubles while the queue stays empty, up to maxIdleMs. */
  readonly pollIntervalMs: number;
  /** The longest wait between polls of an empty queue (default: no backoff). */
  readonly maxIdleMs?: number;
  readonly signal: AbortSignal;
  readonly onOutcome?: (outcome: RunOutcome) => void;
  readonly onError?: (error: unknown) => void;
}

/** The wait before the next poll, given how many empty polls came in a row (exponential). */
export function idleDelay(emptyPolls: number, base: number, max: number): number {
  if (emptyPolls <= 0) return base;
  return Math.min(Math.max(base, max), base * 2 ** Math.min(emptyPolls - 1, 20));
}

/**
 * Run jobs until the signal aborts; sleeps only when the queue is empty or errors. An idle queue is
 * polled less and less often (base, 2×, 4×… up to maxIdleMs), so an idle worker costs almost no
 * database work; the first job found resets the pace, and the next poll is immediate.
 */
export async function runLoop(
  queue: QueueClient,
  handlers: Handlers,
  opts: LoopOptions,
): Promise<void> {
  let empty = 0;
  const max = opts.maxIdleMs ?? opts.pollIntervalMs;
  while (!opts.signal.aborted) {
    try {
      const outcome = await runOnce(queue, handlers, opts.worker);
      opts.onOutcome?.(outcome);
      if (outcome.kind !== 'idle') {
        empty = 0;
        continue;
      }
      empty++;
    } catch (e) {
      opts.onError?.(e);
      empty++;
    }
    const wait = idleDelay(empty, opts.pollIntervalMs, max);
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, wait);
      opts.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true },
      );
    });
  }
}
