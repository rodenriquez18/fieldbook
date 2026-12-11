import type { EmailOtpType, SupabaseClient } from '@supabase/supabase-js';
import { safeNextPath } from './redirect';

const TYPES: readonly EmailOtpType[] = ['email', 'magiclink', 'invite'];
const FAILED = '/sign-in?reason=link';

type AuthClient = Pick<SupabaseClient['auth'], 'verifyOtp' | 'exchangeCodeForSession'>;

/**
 * Turn an email link into a session and return where to go next.
 *
 * Two link shapes reach us:
 * - token_hash + type: our templates in supabase/templates (preferred; works on any device).
 * - code: Supabase's default template, which verifies on Supabase and hands back a PKCE code.
 *   That only works in the browser that asked for the link (the code verifier is in its cookie),
 *   but accepting it means sign-in still works before the custom templates are installed.
 */
export async function confirmEmailLink(params: URLSearchParams, auth: AuthClient): Promise<string> {
  const next = safeNextPath(params.get('next'));

  const code = params.get('code');
  if (code) {
    const { error } = await auth.exchangeCodeForSession(code);
    return error ? FAILED : next;
  }

  const tokenHash = params.get('token_hash');
  const type = params.get('type') as EmailOtpType | null;
  if (!tokenHash || !type || !TYPES.includes(type)) return FAILED;

  const { error } = await auth.verifyOtp({ type, token_hash: tokenHash });
  return error ? FAILED : next;
}
