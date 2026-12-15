import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isPublicPath } from './lib/auth/redirect';
import { redirectOnBrowserHost } from './lib/http';
import { supabasePublicEnv } from './lib/supabase/env';

/**
 * Runs before every page request (Next 16 "proxy", formerly middleware):
 * 1. refreshes the Supabase session cookies (Server Components can't write cookies);
 * 2. sends signed-out visitors of app pages to /sign-in.
 * Pages still verify the user and their active membership themselves (lib/auth/session.ts);
 * RLS is the last line.
 */
export async function proxy(request: NextRequest) {
  const { url, key } = supabasePublicEnv();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  // getUser() verifies the token with Supabase Auth (never trust getSession() for access).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search, searchParams } = request.nextUrl;
  // A link from Supabase's default email template lands on the Site URL with ?code=: finish it.
  const code = searchParams.get('code');
  if (pathname === '/' && code) {
    return redirectOnBrowserHost(
      request,
      `/auth/confirm?code=${encodeURIComponent(code)}`,
      response,
    );
  }
  // QA-003: a disabled account or membership is cut off on the next request of any kind (a page,
  // or a background prefetch). The reason is kept in a short-lived cookie, so whichever request
  // notices first, the person still sees why they were signed out.
  // Invite acceptance runs before the person has a membership, so it's exempt (it checks itself).
  if (user && !isPublicPath(pathname) && !pathname.startsWith('/invite/')) {
    const [{ data: profile }, { count }] = await Promise.all([
      supabase.from('profiles').select('is_active').eq('id', user.id).maybeSingle(),
      supabase
        .from('memberships')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('status', 'active'),
    ]);
    if (!profile?.is_active || !count) {
      const out = redirectOnBrowserHost(request, '/sign-in?reason=disabled', response);
      // Background requests (prefetches, route fetches, server actions) are only turned away. The
      // sign-out happens on a real page load, which the browser marks as a navigation, so the
      // reason is never used up by a request the person didn't see.
      const mode = request.headers.get('sec-fetch-mode');
      if (mode && mode !== 'navigate') return out;
      await supabase.auth.signOut();
      const signedOut = redirectOnBrowserHost(request, '/sign-in?reason=disabled', response);
      signedOut.cookies.set(SIGNED_OUT_REASON, 'disabled', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 600,
      });
      return signedOut;
    }
  }
  if (!user && !isPublicPath(pathname)) {
    if (request.cookies.get(SIGNED_OUT_REASON)?.value === 'disabled') {
      const out = redirectOnBrowserHost(request, '/sign-in?reason=disabled', response);
      out.cookies.delete(SIGNED_OUT_REASON);
      return out;
    }
    const target =
      pathname === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(`${pathname}${search}`)}`;
    return redirectOnBrowserHost(request, target, response);
  }
  return response;
}

const SIGNED_OUT_REASON = 'fieldbook-signed-out';

export const config = {
  // Everything except Next internals and static files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|jpeg|webp|ico)$).*)'],
};
