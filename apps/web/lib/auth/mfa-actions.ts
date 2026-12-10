'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

export type EnrolState =
  | { status: 'idle' }
  | { status: 'enrolling'; factorId: string; qrCode: string; secret: string }
  | { status: 'error' };

export type VerifyState = { status: 'idle' | 'wrong-code' | 'error' };

const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/);

/**
 * Start TOTP enrolment. Unfinished (unverified) factors from earlier attempts are removed first,
 * so a reloaded or abandoned setup never blocks a new one.
 */
export async function startEnrolment(): Promise<EnrolState> {
  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === 'totp' && f.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `Fieldbook ${new Date().toISOString()}`,
  });
  if (error || !data) return { status: 'error' };
  return {
    status: 'enrolling',
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

/** Verify a 6-digit code for a factor; on success the session becomes aal2. */
export async function verifyCode(_prev: VerifyState, form: FormData): Promise<VerifyState> {
  const code = codeSchema.safeParse(form.get('code'));
  const factorId = z.string().uuid().safeParse(form.get('factorId'));
  if (!code.success || !factorId.success) return { status: 'wrong-code' };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factorId.data,
    code: code.data,
  });
  if (error)
    return { status: error.status === 422 || error.status === 400 ? 'wrong-code' : 'error' };
  redirect('/today');
}
