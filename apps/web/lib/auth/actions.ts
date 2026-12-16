'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requestOrigin } from '@/lib/http-origin';
import { createClient } from '@/lib/supabase/server';
import { forgetOwnSession } from '@/lib/view-as/return-session';
import { safeNextPath } from './redirect';

export type SignInState = { status: 'idle' | 'sent' | 'invalid' | 'error'; email?: string };

const emailSchema = z.string().trim().toLowerCase().email().max(254);

/**
 * Send a magic link (spec: invite-only access, rule 4). Sign-ups are off (shouldCreateUser: false),
 * and the answer is the same whether or not the address has an account, so this form can't be
 * used to discover who is registered.
 */
export async function requestSignInLink(_prev: SignInState, form: FormData): Promise<SignInState> {
  const parsed = emailSchema.safeParse(form.get('email'));
  if (!parsed.success) return { status: 'invalid' };
  const next = safeNextPath(form.get('next')?.toString());
  const origin = await requestOrigin();
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  // Unknown addresses are reported as sent; only an outage or rate limit shows an error.
  if (error && error.status !== 400 && error.status !== 422) return { status: 'error' };
  return { status: 'sent', email: parsed.data };
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  // Demo view accounts are shared by Tenkara admins: end this browser's session only.
  const shared = typeof data.user?.app_metadata?.view_as === 'string';
  await supabase.auth.signOut(shared ? { scope: 'local' } : undefined);
  await forgetOwnSession();
  redirect('/sign-in');
}
