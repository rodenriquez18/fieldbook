import type { NextRequest } from 'next/server';
import { confirmEmailLink } from '@/lib/auth/confirm';
import { relativeRedirect } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

/** Email links land here: verify the one-time token or code, set the session cookies, continue. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  return relativeRedirect(await confirmEmailLink(request.nextUrl.searchParams, supabase.auth));
}
