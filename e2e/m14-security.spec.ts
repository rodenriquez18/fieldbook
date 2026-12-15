import { expect, test } from '@playwright/test';

/**
 * M14 security review (web): every response carries the security headers, signed in or not, and
 * Fieldbook can't be framed by another site.
 */
test('security headers on public and protected pages', async ({ request }) => {
  for (const path of ['/sign-in', '/today', '/']) {
    const res = await request.get(path, { maxRedirects: 0 });
    const h = res.headers();
    expect(h['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy'], path).toContain("object-src 'none'");
    expect(h['x-frame-options'], path).toBe('DENY');
    expect(h['x-content-type-options'], path).toBe('nosniff');
    expect(h['referrer-policy'], path).toBe('same-origin');
    expect(h['strict-transport-security'], path).toContain('max-age=');
    expect(h['permissions-policy'], path).toContain('camera=(self)');
    expect(h['x-powered-by'], path).toBeUndefined();
  }
});
