import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { Database } from './database.types';
import { supabasePublicEnv } from './env';

/**
 * Supabase client acting as the signed-in user (cookies), for Server Components, Server Actions
 * and Route Handlers. RLS applies. Server Components can't write cookies, so the session refresh
 * happens in proxy.ts.
 */
export async function createClient() {
  // Read cookies first: it marks the page as per-request (never pre-rendered at build time).
  const store = await cookies();
  const { url, key } = supabasePublicEnv();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component: proxy.ts refreshes the cookies instead.
        }
      },
    },
  });
}
