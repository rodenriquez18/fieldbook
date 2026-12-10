import * as Sentry from '@sentry/node';
import { afterAll, describe, expect, it } from 'vitest';
import { initWorkerSentry } from './sentry.js';

describe('worker Sentry', () => {
  afterAll(async () => {
    await Sentry.close();
  });

  it('is off without SENTRY_DSN', () => {
    expect(initWorkerSentry({ APP_ENV: 'local' })).toBe(false);
  });

  it('sends no personal data, end to end through the real SDK', async () => {
    const sent: string[] = [];
    const transport = () =>
      Sentry.createTransport({ recordDroppedEvent: () => {} }, async (req) => {
        sent.push(typeof req.body === 'string' ? req.body : new TextDecoder().decode(req.body));
        return { statusCode: 200 };
      });
    expect(
      initWorkerSentry(
        { APP_ENV: 'local', SENTRY_DSN: 'https://public@o0.ingest.example.test/1' },
        {
          transport,
          // A release, as CI and Vercel set one: without it Sentry sends no sessions, which hid
          // a session-IP leak locally (regression test).
          release: 'test-release-1',
        },
      ),
    ).toBe(true);

    Sentry.setUser({
      id: 'user-123',
      email: 'operator@mfr-001.example.test',
      ip_address: '203.0.113.9',
    });
    Sentry.captureException(
      new Error('job failed for owner@mfr-001.example.test using sb_secret_N7UND0UgjKTVK-Uodkm0Hg'),
    );
    await Sentry.flush(2000);

    const payload = sent.join('\n');
    expect(payload).toContain('job failed for [redacted] using [redacted]');
    expect(payload).toContain('user-123');
    expect(payload).not.toMatch(/example\.test|sb_secret_|203\.0\.113\.9/);
    // No release-health session envelopes at all.
    expect(payload).not.toMatch(/"type":"session"|"sid":/);
  });
});
