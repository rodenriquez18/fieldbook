import type { NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { safeNextPath } from '@/lib/auth/redirect';
import { relativeRedirect } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

const TYPES: readonly EmailOtpType[] = ['email', 'magiclink', 'invite'];

/** Email links land here: verify the one-time token, set the session cookies, continue. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get('token_hash');
  const type = params.get('type') as EmailOtpType | null;
  const next = safeNextPath(params.get('next'));

  if (!tokenHash || !type || !TYPES.includes(type)) return relativeRedirect('/sign-in?reason=link');

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) return relativeRedirect('/sign-in?reason=link');
  return relativeRedirect(next);
}
