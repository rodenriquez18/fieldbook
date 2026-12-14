import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { JobContext } from '../runner.js';
import { noticeEmailHandler, noticeText, type NoticeEmail } from './notice-email.js';

const notice: NoticeEmail = {
  kind: 'payment_released',
  organization: 'MFR-941',
  program: '941',
  amount_minor: 7000000,
  currency: 'USD',
  emails: ['owner@mfr-941.example.test'],
};
const env = {
  RESEND_API_KEY: 're_test',
  REMINDER_FROM: 'Fieldbook <noreply@example.test>',
  APP_URL: 'https://fieldbook.example.test',
};
const ctx = {
  job: { payload: { notice_id: 'n1' } },
  signal: new AbortController().signal,
  once: async (_k: string, fn: () => Promise<void>) => {
    await fn();
    return 'done' as const;
  },
} as unknown as JobContext;
const db = (n: NoticeEmail) =>
  ({ rpc: async () => ({ data: n, error: null }) }) as unknown as SupabaseClient;

describe('manufacturer notice emails (QA-067)', () => {
  it('tells the owners the amount and how to confirm, with a sign-in link', () => {
    expect(noticeText(notice, env.APP_URL)).toEqual({
      subject: 'Fieldbook: payment released (70,000.00 USD)',
      text:
        'A payment of 70,000.00 USD for Program 941 has been released to MFR-941.\n' +
        'Please confirm in Fieldbook when it arrives, or tell us if it has not.\n\n' +
        'Open Fieldbook: https://fieldbook.example.test/company/payments',
    });
  });

  it('sends to the company owners only, once configured', async () => {
    const sent: Record<string, unknown>[] = [];
    await noticeEmailHandler(db(notice), env, async (_u, init) => {
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return new Response('{}', { status: 200 });
    })(ctx);
    expect(sent).toEqual([expect.objectContaining({ to: ['owner@mfr-941.example.test'] })]);
  });

  it('skips sending when email is not configured, and fails for a retry on provider errors', async () => {
    let calls = 0;
    await noticeEmailHandler(db(notice), {}, async () => {
      calls += 1;
      return new Response('{}');
    })(ctx);
    expect(calls).toBe(0);
    await expect(
      noticeEmailHandler(db(notice), env, async () => new Response('{}', { status: 503 }))(ctx),
    ).rejects.toThrow('email provider error 503');
  });
});
