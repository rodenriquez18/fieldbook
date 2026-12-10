import type { SupabaseClient } from '@supabase/supabase-js';

/** A job row as returned by public.claim_job (ADR 0002). */
export interface Job {
  readonly id: string;
  readonly type: string;
  readonly payload: Record<string, unknown>;
  readonly idempotency_key: string;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly timeout_seconds: number;
}

export type FailResult = 'failed' | 'dead';

/** The queue operations the worker needs. Implemented over Supabase RPC; faked in unit tests. */
export interface QueueClient {
  claim(worker: string, types?: readonly string[]): Promise<Job | null>;
  complete(jobId: string, worker: string): Promise<boolean>;
  fail(jobId: string, worker: string, error: string): Promise<FailResult | null>;
  effectDone(jobId: string, effect: string): Promise<boolean>;
  recordEffect(jobId: string, effect: string): Promise<boolean>;
}

function unwrap<T>(result: { data: T; error: { message: string } | null }, op: string): T {
  if (result.error) throw new Error(`${op} failed: ${result.error.message}`);
  return result.data;
}

/** QueueClient over the service-role Supabase client (security-definer SQL functions). */
export function supabaseQueue(db: SupabaseClient): QueueClient {
  return {
    async claim(worker, types) {
      const rows = unwrap(
        await db.rpc('claim_job', { p_worker: worker, p_types: types ? [...types] : null }),
        'claim_job',
      ) as Job[] | null;
      return rows?.[0] ?? null;
    },
    async complete(jobId, worker) {
      return unwrap(
        await db.rpc('complete_job', { p_job: jobId, p_worker: worker }),
        'complete_job',
      ) as boolean;
    },
    async fail(jobId, worker, error) {
      return unwrap(
        await db.rpc('fail_job', { p_job: jobId, p_worker: worker, p_error: error }),
        'fail_job',
      ) as FailResult | null;
    },
    async effectDone(jobId, effect) {
      return unwrap(
        await db.rpc('job_effect_done', { p_job: jobId, p_effect: effect }),
        'job_effect_done',
      ) as boolean;
    },
    async recordEffect(jobId, effect) {
      return unwrap(
        await db.rpc('record_job_effect', { p_job: jobId, p_effect: effect }),
        'record_job_effect',
      ) as boolean;
    },
  };
}
