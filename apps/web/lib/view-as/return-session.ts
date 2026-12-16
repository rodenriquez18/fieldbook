import 'server-only';
import { cookies } from 'next/headers';
import { requestOrigin } from '@/lib/http-origin';

/**
 * "Back to my account" for the demo role viewer (Rod, Dec 16). When an admin switches into a demo
 * account, their own session is kept, not ended: its refresh token waits in this cookie, readable
 * by the server only. Coming back restores that session, so they need no email and no second
 * two-step sign-in. The cookie gives no more than the admin's own session already gave this browser.
 */
export const RETURN_COOKIE = 'fieldbook-view-as-return';
const TWELVE_HOURS = 12 * 60 * 60;

export async function keepOwnSession(refreshToken: string): Promise<void> {
  const store = await cookies();
  store.set(RETURN_COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: (await requestOrigin()).startsWith('https:'),
    path: '/',
    maxAge: TWELVE_HOURS,
  });
}

export async function ownSession(): Promise<string | null> {
  return (await cookies()).get(RETURN_COOKIE)?.value ?? null;
}

export async function forgetOwnSession(): Promise<void> {
  (await cookies()).delete(RETURN_COOKIE);
}
