import { NextResponse, type NextRequest } from 'next/server';

/**
 * Redirect with a RELATIVE Location (e.g. "/today"), so the browser stays on the host it used.
 * Building an absolute URL from request.url can name a different host (e.g. "localhost" behind
 * `next start` or a proxy), where the session cookies don't apply (found by e2e, Dec 10, 2026).
 * Cookies already set on `carry` (e.g. a refreshed session) are copied across.
 */
export function relativeRedirect(path: string, carry?: NextResponse): NextResponse {
  if (!path.startsWith('/') || path.startsWith('//'))
    throw new Error(`not a same-site path: ${path}`);
  const res = new NextResponse(null, { status: 307, headers: { Location: path } });
  if (carry) for (const cookie of carry.cookies.getAll()) res.cookies.set(cookie);
  return res;
}

/**
 * Absolute redirect on the host the browser actually used (Host / X-Forwarded-Host), for
 * proxy.ts, where Next requires an absolute Location. request.url can name another host.
 */
export function redirectOnBrowserHost(
  request: NextRequest,
  path: string,
  carry?: NextResponse,
): NextResponse {
  if (!path.startsWith('/') || path.startsWith('//'))
    throw new Error(`not a same-site path: ${path}`);
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host;
  const proto =
    request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  const res = NextResponse.redirect(new URL(path, `${proto}://${host}`));
  if (carry) for (const cookie of carry.cookies.getAll()) res.cookies.set(cookie);
  return res;
}
