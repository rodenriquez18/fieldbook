'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { roleSchema, type Role } from '@fieldbook/domain';
import { requireActiveUser } from '@/lib/auth/session';
import { requestOrigin } from '@/lib/http-origin';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export type InviteFormState = {
  status:
    | 'idle'
    | 'sent'
    | 'invalid'
    | 'not-allowed'
    | 'already-member'
    | 'already-invited'
    | 'other-org'
    | 'email-failed'
    | 'error';
  email?: string;
};

const inviteSchema = z.object({
  organizationId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(254),
  role: roleSchema,
});

/**
 * Email the invite. Supabase Auth sends an "invite" email to new people and a sign-in link to
 * people who already have an account (an admin decision, EC-30). Both land on /auth/confirm and
 * continue to /invite/accept with the one-time token.
 */
async function sendInviteEmail(email: string, token: string): Promise<boolean> {
  const origin = await requestOrigin();
  const next = `/invite/accept?token=${token}`;
  const redirectTo = `${origin}/auth/confirm?next=${encodeURIComponent(next)}`;
  const admin = createAdminClient();
  const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (!invited.error) return true;
  if (invited.error.status === 422 || /already/i.test(invited.error.message)) {
    const supabase = await createClient();
    const link = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
    });
    return !link.error;
  }
  return false;
}

function stateForError(message: string, code: string | undefined): InviteFormState['status'] {
  if (code === '42501') return 'not-allowed';
  if (/already a member/.test(message)) return 'already-member';
  if (code === '23505') return 'already-invited';
  if (/another organisation/.test(message)) return 'other-org';
  return 'error';
}

export async function inviteMember(
  _prev: InviteFormState,
  form: FormData,
): Promise<InviteFormState> {
  await requireActiveUser();
  const parsed = inviteSchema.safeParse({
    organizationId: form.get('organizationId'),
    email: form.get('email'),
    role: form.get('role'),
  });
  if (!parsed.success) return { status: 'invalid' };
  const { organizationId, email, role } = parsed.data;

  // Authorisation happens in the database, as the signed-in user (private.may_invite).
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_invite', {
    p_org: organizationId,
    p_email: email,
    p_roles: [role as Role],
  });
  if (error) return { status: stateForError(error.message, error.code), email };
  const token = data?.[0]?.token;
  if (!token) return { status: 'error', email };

  const sent = await sendInviteEmail(email, token);
  revalidatePath('/people');
  return { status: sent ? 'sent' : 'email-failed', email };
}

const idSchema = z.string().uuid();

export type InviteActionState = { status: 'idle' | 'done' | 'email-failed' | 'error' };

/** Re-send: replaces the token (the old link stops working) and emails the new one. */
export async function resendInvite(form: FormData): Promise<InviteActionState> {
  await requireActiveUser();
  const id = idSchema.safeParse(form.get('inviteId'));
  const email = z.string().email().safeParse(form.get('email'));
  if (!id.success || !email.success) return { status: 'error' };
  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc('resend_invite', { p_invite: id.data });
  if (error || !token) return { status: 'error' };
  const sent = await sendInviteEmail(email.data, token);
  revalidatePath('/people');
  return { status: sent ? 'done' : 'email-failed' };
}

/** Cancel: the link stops working. Returns a result so the page can show it (no silent throw). */
export async function cancelInvite(form: FormData): Promise<InviteActionState> {
  await requireActiveUser();
  const id = idSchema.safeParse(form.get('inviteId'));
  if (!id.success) return { status: 'error' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_invite', { p_invite: id.data });
  if (error) return { status: 'error' };
  revalidatePath('/people');
  return { status: 'done' };
}

const orgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/),
  kind: z.enum(['manufacturer', 'expert_partner']),
  timeZone: z.string().trim().min(1).max(64),
});

export type OrgFormState = {
  status: 'idle' | 'created' | 'invalid' | 'duplicate' | 'not-allowed' | 'error';
  id?: string;
};

/** Datafield admins create manufacturer (or expert partner) organisations; RLS enforces it. */
export async function createOrganization(
  _prev: OrgFormState,
  form: FormData,
): Promise<OrgFormState> {
  await requireActiveUser();
  const parsed = orgSchema.safeParse({
    name: form.get('name'),
    code: form.get('code'),
    kind: form.get('kind'),
    timeZone: form.get('timeZone'),
  });
  if (!parsed.success) return { status: 'invalid' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('organizations')
    .insert({
      name: parsed.data.name,
      code: parsed.data.code,
      kind: parsed.data.kind,
      time_zone: parsed.data.timeZone,
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return { status: 'duplicate' };
    if (error.code === '42501') return { status: 'not-allowed' };
    return { status: 'error' };
  }
  revalidatePath('/people');
  return { status: 'created', id: data.id };
}
