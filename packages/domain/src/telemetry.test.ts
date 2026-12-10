import { describe, expect, it } from 'vitest';
import {
  SENTRY_NO_PERSONAL_DATA,
  scrubEvent,
  scrubText,
  withoutSessionTracking,
} from './telemetry.js';

describe('scrubText', () => {
  it('redacts emails, bearer tokens, Supabase keys and JWTs', () => {
    const text =
      'invite for owner@mfr-001.example.test failed; Authorization: Bearer abc.def-123 ' +
      'key sb_secret_N7UND0UgjKTVK-Uodkm0Hg jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig_part-1';
    const out = scrubText(text);
    expect(out).not.toMatch(/example\.test|abc\.def|sb_secret_|eyJhbGci/);
    expect(out).toContain('invite for [redacted] failed');
    expect(out).toContain('Bearer [redacted]');
  });

  it('redacts IPv4 and IPv6 addresses', () => {
    expect(scrubText('client 203.0.113.9 via 2001:db8:85a3::8a2e:370:7334 and 10.0.0.1')).toBe(
      'client [redacted] via [redacted] and [redacted]',
    );
    expect(scrubText('from fe80:0:0:0:202:b3ff:fe1e:8329 or ::1')).toBe(
      'from [redacted] or [redacted]',
    );
  });

  it('does not mistake versions or measurements for IP addresses', () => {
    expect(scrubText('Next.js 16.5.1, node v22.23.5, 60.5 °C, 999.1.1.1')).toBe(
      'Next.js 16.5.1, node v22.23.5, 60.5 °C, 999.1.1.1',
    );
    expect(scrubText('received 14:32:10, window 07:00-09:00, ratio 3:1')).toBe(
      'received 14:32:10, window 07:00-09:00, ratio 3:1',
    );
  });

  it('leaves ordinary text alone', () => {
    expect(scrubText('Run FB-001-R003-S01 failed at day 7')).toBe(
      'Run FB-001-R003-S01 failed at day 7',
    );
  });
});

describe('scrubEvent', () => {
  it('keeps only an opaque user id', () => {
    const e = scrubEvent({
      user: { id: 'u-1', email: 'a@b.example.test', ip_address: '1.2.3.4', username: 'Ana' },
    });
    expect(e.user).toEqual({ id: 'u-1' });
  });

  it('drops users without an id entirely', () => {
    expect(scrubEvent({ user: { email: 'a@b.example.test' } }).user).toBeUndefined();
  });

  it('removes cookies, bodies and query strings, and redacts sensitive headers', () => {
    const e = scrubEvent({
      request: {
        url: 'https://app.example.test/runs',
        cookies: { sb: 'x' },
        data: { password: 'p' },
        query_string: 'token=abc',
        headers: {
          Authorization: 'Bearer x',
          Cookie: 'sb=1',
          'User-Agent': 'Mozilla',
          'X-Forwarded-For': '1.2.3.4',
        },
      },
    });
    expect(e.request).toEqual({
      url: 'https://app.example.test/runs',
      headers: {
        Authorization: '[redacted]',
        Cookie: '[redacted]',
        'User-Agent': 'Mozilla',
        'X-Forwarded-For': '[redacted]',
      },
    });
  });

  it('scrubs messages, exception values and extra data at any depth', () => {
    const e = scrubEvent({
      message: 'failed for ops@datafield.example.test',
      exception: { values: [{ value: 'bad key sb_publishable_abc123' }] },
      extra: { nested: { deeper: ['someone@example.test'] } },
    });
    expect(JSON.stringify(e)).not.toMatch(/@|sb_publishable_/);
  });

  it('does not mutate the original event', () => {
    const original = { user: { id: 'u', email: 'a@b.example.test' } };
    scrubEvent(original);
    expect(original.user.email).toBe('a@b.example.test');
  });
});

describe('SENTRY_NO_PERSONAL_DATA', () => {
  it('turns every personal-data category off', () => {
    expect(SENTRY_NO_PERSONAL_DATA).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });
});

describe('withoutSessionTracking', () => {
  it('removes the session integrations and keeps the rest', () => {
    const names = withoutSessionTracking([
      { name: 'ProcessSession' },
      { name: 'BrowserSession' },
      { name: 'LinkedErrors' },
    ]).map((i) => i.name);
    expect(names).toEqual(['LinkedErrors']);
  });
});
