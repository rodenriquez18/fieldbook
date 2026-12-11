import { describe, expect, it, vi } from 'vitest';
import { confirmEmailLink } from './confirm';

function fakeAuth(error: unknown = null) {
  return {
    verifyOtp: vi.fn().mockResolvedValue({ data: {}, error }),
    exchangeCodeForSession: vi.fn().mockResolvedValue({ data: {}, error }),
  };
}
const run = (query: string, auth = fakeAuth()) =>
  confirmEmailLink(new URLSearchParams(query), auth as never);

describe('confirmEmailLink', () => {
  it('verifies a token-hash link and continues to next', async () => {
    const auth = fakeAuth();
    await expect(run('token_hash=abc&type=magiclink&next=/tasks', auth)).resolves.toBe('/tasks');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'abc' });
  });

  // Regression: Supabase's default template returns ?code=, which used to be rejected.
  it('exchanges a PKCE code from the default template', async () => {
    const auth = fakeAuth();
    await expect(run('code=xyz', auth)).resolves.toBe('/today');
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('xyz');
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ['a failed code exchange', 'code=xyz'],
    ['a failed token check', 'token_hash=abc&type=email'],
  ])('sends %s back to sign-in', async (_label, query) => {
    await expect(run(query, fakeAuth(new Error('expired')))).resolves.toBe('/sign-in?reason=link');
  });

  it.each(['', 'token_hash=abc', 'type=email', 'token_hash=abc&type=recovery'])(
    'rejects incomplete or unsupported links (%s)',
    async (query) => {
      await expect(run(query)).resolves.toBe('/sign-in?reason=link');
    },
  );

  it('never follows an off-site next', async () => {
    await expect(run('code=xyz&next=https://evil.example')).resolves.toBe('/today');
  });
});
