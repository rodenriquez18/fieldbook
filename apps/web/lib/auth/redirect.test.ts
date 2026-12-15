import { describe, expect, it } from 'vitest';
import { isPublicPath, safeNextPath } from './redirect';

describe('safeNextPath', () => {
  it.each([
    ['/samples', '/samples'],
    ['/invite/accept?token=abc', '/invite/accept?token=abc'],
    ['/today#x', '/today'],
  ])('keeps same-site path %s', (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    'https://evil.example.test/',
    '//evil.example.test/path',
    '/\\evil.example.test',
    'javascript:alert(1)',
    'today',
    '/x\r\nSet-Cookie: a=b',
    '',
    null,
    undefined,
  ])('rejects %j', (input) => {
    expect(safeNextPath(input)).toBe('/today');
  });
});

describe('isPublicPath', () => {
  it('lets sign-in, auth callbacks and static app files through', () => {
    for (const p of [
      '/sign-in',
      '/auth/confirm',
      '/manifest.webmanifest',
      '/icons/icon-192.png',
      '/design-system',
      '/d/some-buyer-token',
    ]) {
      expect(isPublicPath(p)).toBe(true);
    }
  });
  it('protects the app', () => {
    for (const p of [
      '/',
      '/today',
      '/tasks',
      '/account',
      '/people',
      '/invite/accept',
      '/sign-in-x',
      '/authx',
      '/download',
      '/d',
    ]) {
      expect(isPublicPath(p)).toBe(false);
    }
  });
});
