import type { NextRequest } from 'next/server';
import { relativeRedirect } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

const REASONS = [
  'invite_not_found',
  'invite_revoked',
  'invite_used',
  'invite_expired',
  'invite_wrong_account',
  'membership_disabled',
] as const;

/**
 * The invite email signs the person in (via /auth/confirm) and lands here with the one-time token.
 * accept_invite checks everything (token, expiry, email match) and creates the membership.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!/^[0-9a-f]{64}$/.test(token))
    return relativeRedirect('/invite/problem?reason=invite_not_found');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return relativeRedirect(`/sign-in?next=${encodeURIComponent(`/invite/accept?token=${token}`)}`);

  const { error } = await supabase.rpc('accept_invite', { p_token: token });
  if (error) {
    const reason = REASONS.find((r) => error.message === r) ?? 'invite_not_found';
    return relativeRedirect(`/invite/problem?reason=${reason}`);
  }
  return relativeRedirect('/today');
}
