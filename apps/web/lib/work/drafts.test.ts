import { describe, expect, it } from 'vitest';
import { DRAFT_TTL_MS, isExpired } from './drafts';

describe('draft expiry (spec: drafts never submitted expire after 14 days)', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  it('keeps drafts up to 14 days old', () => {
    expect(isExpired(new Date(now - 60_000).toISOString(), now)).toBe(false);
    expect(isExpired(new Date(now - DRAFT_TTL_MS).toISOString(), now)).toBe(false);
  });
  it('drops older drafts and unreadable dates', () => {
    expect(isExpired(new Date(now - DRAFT_TTL_MS - 1).toISOString(), now)).toBe(true);
    expect(isExpired('not a date', now)).toBe(true);
  });
});
