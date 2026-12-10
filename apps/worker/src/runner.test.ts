import { describe, expect, it, vi } from 'vitest';
import { FakeQueue } from './fake-queue.js';
import { runLoop, runOnce, type Handlers } from './runner.js';

describe('runOnce', () => {
  it('is idle when nothing is due', async () => {
    expect(await runOnce(new FakeQueue(), { 'test.echo': async () => {} }, 'w')).toEqual({
      kind: 'idle',
    });
  });

  it('runs a handler and completes the job', async () => {
    const q = new FakeQueue();
    const job = q.add('test.echo', { payload: { n: 1 } });
    const seen: unknown[] = [];
    const out = await runOnce(
      q,
      { 'test.echo': async (ctx) => void seen.push(ctx.job.payload) },
      'w',
    );
    expect(out.kind).toBe('succeeded');
    expect(seen).toEqual([{ n: 1 }]);
    expect(q.jobs.find((j) => j.id === job.id)?.status).toBe('succeeded');
  });

  it('records a handler error and retries, then dead-letters after the last attempt', async () => {
    const q = new FakeQueue();
    q.add('test.flaky', { max_attempts: 2 });
    const handlers: Handlers = {
      'test.flaky': async () => {
        throw new Error('boom');
      },
    };
    expect(await runOnce(q, handlers, 'w')).toMatchObject({ kind: 'failed', error: 'boom' });
    expect(await runOnce(q, handlers, 'w')).toMatchObject({ kind: 'dead', error: 'boom' });
    expect(await runOnce(q, handlers, 'w')).toEqual({ kind: 'idle' });
  });

  it('only claims job types it has handlers for', async () => {
    const q = new FakeQueue();
    q.add('test.unknown');
    expect(await runOnce(q, { 'test.echo': async () => {} }, 'w')).toEqual({ kind: 'idle' });
  });

  it('fails a job that exceeds its timeout and aborts its signal', async () => {
    vi.useFakeTimers();
    try {
      const q = new FakeQueue();
      q.add('test.slow', { timeout_seconds: 2 });
      let aborted = false;
      const pending = runOnce(
        q,
        {
          'test.slow': (ctx) =>
            new Promise<void>((resolve) => {
              ctx.signal.addEventListener('abort', () => {
                aborted = true;
                resolve();
              });
            }),
        },
        'w',
      );
      await vi.advanceTimersByTimeAsync(2_000);
      const out = await pending;
      expect(out).toMatchObject({ kind: 'failed', error: 'job timed out after 2s' });
      expect(aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a lost lease instead of completing someone else’s job', async () => {
    const q = new FakeQueue();
    const job = q.add('test.echo');
    const out = await runOnce(q, { 'test.echo': async () => q.expireLease(job.id) }, 'w');
    expect(out.kind).toBe('lost_lease');
  });

  it('QA-046: a crash after the side effect, before acknowledging, does not repeat the effect', async () => {
    const q = new FakeQueue();
    const job = q.add('test.notify');
    let sent = 0;
    let crash = true;
    const handlers: Handlers = {
      'test.notify': async (ctx) => {
        await ctx.once('notification.sent', async () => {
          sent += 1;
        });
        if (crash) {
          crash = false;
          q.expireLease(job.id); // the process dies here: no complete/fail is ever sent
          throw new Error('process killed');
        }
      },
    };
    expect((await runOnce(q, handlers, 'worker-1')).kind).toBe('lost_lease');
    expect((await runOnce(q, handlers, 'worker-2')).kind).toBe('succeeded');
    expect(sent).toBe(1);
  });
});

describe('runLoop', () => {
  it('drains the queue and stops when aborted', async () => {
    const q = new FakeQueue();
    q.add('test.echo');
    q.add('test.echo');
    const stop = new AbortController();
    const kinds: string[] = [];
    await runLoop(
      q,
      { 'test.echo': async () => {} },
      {
        worker: 'w',
        pollIntervalMs: 1,
        signal: stop.signal,
        onOutcome: (o) => {
          kinds.push(o.kind);
          if (o.kind === 'idle') stop.abort();
        },
      },
    );
    expect(kinds).toEqual(['succeeded', 'succeeded', 'idle']);
  });
});
