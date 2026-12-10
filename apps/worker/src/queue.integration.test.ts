/**
 * Integration tests against a real local Supabase (pnpm db:start). Run: pnpm test:integration
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (scripts/local-supabase-env.sh prints them).
 */
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supabaseQueue, type QueueClient } from './queue.js';
import { runOnce } from './runner.js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for integration tests');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const queue = supabaseQueue(db);

async function job(id: string) {
  const { data, error } = await db.from('jobs').select('*').eq('id', id).single();
  if (error) throw error;
  return data as { status: string; attempts: number; last_error: string | null };
}

describe('job queue against Supabase', () => {
  let type: string;
  beforeAll(() => {
    // A job type unique to this run, so leftovers from other runs are never claimed.
    // Job types are letters only (database constraint), so map the random hex to a-p.
    const letters = randomUUID()
      .replace(/-/g, '')
      .slice(0, 12)
      .replace(/[0-9a-f]/g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)] ?? 'a');
    type = `test.it_${letters}`;
  });
  afterAll(async () => {
    // Leave the shared local database as we found it.
    const { error } = await db.from('jobs').delete().eq('type', type);
    if (error) throw error;
  });

  it('enqueue is idempotent through the API', async () => {
    const k = `it:${randomUUID()}`;
    const a = await db.rpc('enqueue_job', { p_type: type, p_idempotency_key: k });
    const b = await db.rpc('enqueue_job', { p_type: type, p_idempotency_key: k });
    expect(a.error).toBeNull();
    expect(b.data).toBe(a.data);
    await runOnce(queue, { [type]: async () => {} }, 'it-worker');
  });

  it('QA-046: worker crashes after the side effect, before acknowledging; the retry does not repeat it', async () => {
    const enq = await db.rpc('enqueue_job', {
      p_type: type,
      p_idempotency_key: `it:${randomUUID()}`,
      p_timeout_seconds: 60,
    });
    expect(enq.error).toBeNull();
    const id = enq.data as string;

    let sideEffects = 0;
    const handlers = {
      [type]: async (ctx: Parameters<Parameters<typeof runOnce>[1][string]>[0]) => {
        await ctx.once('notification.sent', async () => {
          sideEffects += 1;
        });
      },
    };

    // Worker 1 does the work, then dies: it never reports completion or failure.
    const dying: QueueClient = { ...queue, complete: async () => true, fail: async () => 'failed' };
    await runOnce(dying, handlers, 'worker-1');
    expect(sideEffects).toBe(1);
    expect((await job(id)).status).toBe('running');

    // Its lease expires (simulated by moving the deadline into the past).
    const expire = await db
      .from('jobs')
      .update({ locked_until: new Date(Date.now() - 1000).toISOString() })
      .eq('id', id);
    expect(expire.error).toBeNull();

    // Worker 2 retries the same job.
    const outcome = await runOnce(queue, handlers, 'worker-2');
    expect(outcome.kind).toBe('succeeded');
    expect(sideEffects).toBe(1);
    const after = await job(id);
    expect(after.status).toBe('succeeded');
    expect(after.attempts).toBe(2);
  });

  it('a failing handler is retried later and its error saved', async () => {
    const enq = await db.rpc('enqueue_job', {
      p_type: type,
      p_idempotency_key: `it:${randomUUID()}`,
    });
    const outcome = await runOnce(
      queue,
      {
        [type]: async () => {
          throw new Error('upstream 503');
        },
      },
      'w',
    );
    expect(outcome).toMatchObject({ kind: 'failed', error: 'upstream 503' });
    const row = await job(enq.data as string);
    expect(row.status).toBe('failed');
    expect(row.last_error).toBe('upstream 503');
  });
});
