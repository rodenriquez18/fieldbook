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
  if (!user && !isPublicPath(pathname)) {
    const target =
      pathname === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(`${pathname}${search}`)}`;
    return redirectOnBrowserHost(request, target, response);
  }
  return response;
}

export const config = {
  // Everything except Next internals and static files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|jpeg|webp|ico)$).*)'],
};
