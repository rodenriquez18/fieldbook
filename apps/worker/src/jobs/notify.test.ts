import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { JobContext } from '../runner.js';
import {
  digestDue,
  digestTick,
  formatAmount,
  notifyHandler,
  slackText,
  type Notification,
} from './notify.js';

const base: Notification = {
  id: '11111111-1111-4111-8111-111111111111',
  channel: 'review',
  event: 'production_logged',
  payload: { manufacturer: 'MFR-001', program: '001', run: 'R001', flags: 2 },
  link_path: '/review/22222222-2222-4222-8222-222222222222',
  status: 'pending',
  thread_channel: null,
  thread_ts: null,
};
const env = { SLACK_BOT_TOKEN: 'xoxb-test', APP_URL: 'https://fieldbook.example.test' };

function harness(n: Notification) {
  const state = {
    n: { ...n },
    records: [] as Record<string, unknown>[],
    effects: new Set<string>(),
  };
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'notification_to_post') return { data: state.n, error: null };
      if (fn === 'record_notification') {
        state.records.push(args);
        if (args.p_status === 'sent') state.n = { ...state.n, status: 'sent' };
        return { data: null, error: null };
      }
      return { data: null, error: { message: `unexpected ${fn}` } };
    },
  } as unknown as SupabaseClient;
  // Like the real runner: an effect is remembered only after it succeeds (QA-046).
  const ctx = {
    job: { payload: { notification_id: n.id } },
    signal: new AbortController().signal,
    once: async (key: string, fn: () => Promise<void>) => {
      if (state.effects.has(key)) return 'skipped' as const;
      await fn();
      state.effects.add(key);
      return 'done' as const;
    },
  } as unknown as JobContext;
  return { state, db, ctx };
}

function slack(responses: (() => Promise<Response>)[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next();
  };
  return { calls, fetchImpl };
}
const ok = (ts: string) => async () =>
  new Response(JSON.stringify({ ok: true, channel: 'C1', ts }), { status: 200 });

describe('Slack notifications', () => {
  it('QA-063: carries codes, counts and a sign-in link only', () => {
    expect(slackText(base, env.APP_URL)).toBe(
      'MFR-001 · Program 001 · R001: production log submitted · 2 flags\n' +
        'Open in Fieldbook (sign-in required): https://fieldbook.example.test/review/22222222-2222-4222-8222-222222222222',
    );
    const review = slackText(
      {
        ...base,
        event: 'review_decision',
        payload: { ...base.payload, decision: 'invalid', flags: 1 },
      },
      env.APP_URL,
    );
    expect(review).toContain('data review decision · Invalid · 1 flag');
  });

  it('QA-063: amounts appear on the payments channel only', () => {
    const payment: Notification = {
      ...base,
      channel: 'payments',
      event: 'payment_approved',
      payload: { manufacturer: 'MFR-001', program: '001', amount_minor: 150000, currency: 'USD' },
      link_path: '/payments/33333333-3333-4333-8333-333333333333',
    };
    expect(slackText(payment, env.APP_URL)).toContain('payment approved · 1,500.00 USD');
    expect(slackText({ ...payment, channel: 'review' }, env.APP_URL)).not.toContain('USD');
    expect(formatAmount(150000, 'JPY')).toBe('150,000 JPY');
  });

  it('is recorded as not configured, without posting, when Slack is not set up', async () => {
    const { state, db, ctx } = harness(base);
    const { calls, fetchImpl } = slack([]);
    await notifyHandler(db, {}, fetchImpl)(ctx);
    expect(calls).toHaveLength(0);
    expect(state.records).toEqual([
      expect.objectContaining({ p_status: 'not_configured', p_slack_ts: null }),
    ]);
  });

  it('QA-064: a Slack outage fails the job for a retry; once Slack is back it is posted once', async () => {
    const { state, db, ctx } = harness(base);
    const { calls, fetchImpl } = slack([
      async () => {
        throw new Error('network down');
      },
      async () =>
        new Response(JSON.stringify({ ok: false, error: 'ratelimited' }), { status: 429 }),
      ok('1700000000.000100'),
    ]);
    const handler = notifyHandler(db, env, fetchImpl);
    await expect(handler(ctx)).rejects.toThrow('network down');
    await expect(handler(ctx)).rejects.toThrow('slack post failed: 429 ratelimited');
    expect(state.records).toHaveLength(0);
    await handler(ctx);
    await handler(ctx);
    expect(calls).toHaveLength(3);
    expect(state.records).toEqual([
      expect.objectContaining({
        p_status: 'sent',
        p_slack_channel: 'C1',
        p_slack_ts: '1700000000.000100',
      }),
    ]);
  });

  it('QA-068: synthetic programs post to the demo channel; later events reply in the run thread', async () => {
    const demo = harness({ ...base, channel: 'demo' });
    const s1 = slack([ok('1.1')]);
    await notifyHandler(demo.db, env, s1.fetchImpl)(demo.ctx);
    expect(s1.calls[0]?.body).toMatchObject({ channel: '#fieldbook-demo' });
    expect(s1.calls[0]?.body).not.toHaveProperty('thread_ts');

    const reply = harness({ ...base, thread_channel: 'C-REVIEW', thread_ts: '1.1' });
    const s2 = slack([ok('1.2')]);
    await notifyHandler(
      reply.db,
      { ...env, SLACK_CHANNEL_REVIEW: '#qa-review' },
      s2.fetchImpl,
    )(reply.ctx);
    expect(s2.calls[0]?.url).toBe('https://slack.com/api/chat.postMessage');
    expect(s2.calls[0]?.body).toMatchObject({
      channel: 'C-REVIEW',
      thread_ts: '1.1',
      unfurl_media: false,
    });
  });
});

describe('daily digest (optional)', () => {
  const digest: Notification = {
    ...base,
    event: 'daily_digest',
    payload: { program: '001', submissions: 5, awaiting_review: 2 },
    link_path: '/programs/22222222-2222-4222-8222-222222222222',
  };

  it('QA-063: counts and a sign-in link only', () => {
    expect(slackText(digest, env.APP_URL)).toBe(
      'Program 001: daily digest · 5 submissions in the last 24 hours · 2 waiting for review\n' +
        'Open in Fieldbook (sign-in required): https://fieldbook.example.test/programs/22222222-2222-4222-8222-222222222222',
    );
  });

  it('is off unless SLACK_DAILY_DIGEST is set, and waits for the configured hour', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 15, h, 30));
    expect(digestDue({}, at(12))).toBe(false);
    expect(digestDue({ SLACK_DAILY_DIGEST: 'on' }, at(6))).toBe(false);
    expect(digestDue({ SLACK_DAILY_DIGEST: 'on' }, at(7))).toBe(true);
    expect(digestDue({ SLACK_DAILY_DIGEST: 'true', SLACK_DIGEST_HOUR_UTC: '18' }, at(17))).toBe(
      false,
    );
    expect(
      digestDue({ SLACK_DAILY_DIGEST: 'true', SLACK_DIGEST_HOUR_UTC: 'nonsense' }, at(7)),
    ).toBe(true);
  });

  it('queues through the database only when due', async () => {
    const calls: string[] = [];
    const db = {
      rpc: async (fn: string) => {
        calls.push(fn);
        return { data: 2, error: null };
      },
    } as unknown as SupabaseClient;
    expect(await digestTick(db, {}, new Date(Date.UTC(2026, 11, 15, 12)))).toBe(0);
    expect(
      await digestTick(db, { SLACK_DAILY_DIGEST: '1' }, new Date(Date.UTC(2026, 11, 15, 12))),
    ).toBe(2);
    expect(calls).toEqual(['queue_daily_digest']);
  });
});
