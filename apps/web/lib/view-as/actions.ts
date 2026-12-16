'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';
import {
  VIEW_AS_ROLES,
  viewAsAllowed,
  viewAsEmail,
  viewAsEnvironment,
  type ViewAsRole,
} from './roles';
import { forgetOwnSession, keepOwnSession, ownSession } from './return-session';

const NAMES: Record<ViewAsRole, string> = {
  operator: 'Operator',
  supervisor: 'Supervisor',
  company_owner: 'Company owner',
  program_designer: 'Program designer',
  data_reviewer: 'Data reviewer',
  expert_reviewer: 'Expert reviewer',
  payment_approver: 'Payment approver',
  finance: 'Finance',
};

const fail = (message: string): ActionResult => ({ ok: false, message });

/**
 * Switch this browser into the demo account for one role (Rod, Dec 15). Refused unless:
 * APP_ENV is demo (or local), the database holds no real program, and the person is a Tenkara
 * admin or already in a demo view account. The account's permissions are the real ones, checked by
 * the database as for anyone. Every switch is recorded in view_as_events.
 */
export async function switchView(fd: FormData): Promise<ActionResult> {
  if (!viewAsEnvironment(process.env.APP_ENV))
    return fail('Viewing as another role is available on the demo site only.');
  const parsed = z
    .enum(VIEW_AS_ROLES.map((r) => r.role) as [ViewAsRole, ...ViewAsRole[]])
    .safeParse(String(fd.get('role') ?? ''));
  if (!parsed.success) return fail('Choose a role.');
  const role = parsed.data;

  const user = await requireActiveUser();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const inDemoView = typeof auth.user?.app_metadata?.view_as === 'string';
  if (!isDatafieldAdmin(user) && !inDemoView)
    return fail('Only Tenkara admins can view the app as another role.');

  const db = createAdminClient();
  const real = await db
    .from('programs')
    .select('id', { count: 'exact', head: true })
    .eq('program_type', 'real');
  if (real.error) return fail(real.error.message);
  if (!viewAsAllowed(process.env.APP_ENV, real.count ?? 0))
    return fail('This database holds real programs, so viewing as another role is switched off.');

  // The organisation the role belongs to: Tenkara, or the manufacturer assigned to Program 000.
  const kind = VIEW_AS_ROLES.find((r) => r.role === role)?.org ?? 'datafield';
  let orgId: string | null = null;
  if (kind === 'datafield') {
    const { data } = await db
      .from('organizations')
      .select('id')
      .eq('kind', 'datafield')
      .order('created_at')
      .limit(1)
      .maybeSingle();
    orgId = data?.id ?? null;
  } else {
    const { data } = await db
      .from('assignments')
      .select('organization_id, programs!inner ( code )')
      .eq('programs.code', '000')
      .order('created_at')
      .limit(1)
      .maybeSingle();
    orgId = data?.organization_id ?? null;
  }
  if (!orgId) return fail('Run the demo seed first: Program 000 has no manufacturer yet.');

  // The demo account: created on first use, flagged as a view account by Tenkara (users can't edit it).
  const email = viewAsEmail(role);
  let targetId: string;
  const { data: existing } = await db
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();
  if (existing) {
    targetId = existing.id;
    const flagged = await db.auth.admin.updateUserById(targetId, {
      app_metadata: { view_as: role },
    });
    if (flagged.error) return fail(flagged.error.message);
  } else {
    const created = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { view_as: role },
    });
    if (created.error) {
      // Another switch created it a moment ago.
      const { data: again } = await db
        .from('profiles')
        .select('id')
        .eq('email', email)
        .maybeSingle();
      if (!again) return fail(created.error.message);
      targetId = again.id;
    } else targetId = created.data.user.id;
  }
  const steps = [
    await db
      .from('profiles')
      .update({ full_name: `${NAMES[role]} (demo view)`, is_active: true })
      .eq('id', targetId),
    await db
      .from('memberships')
      .upsert(
        { organization_id: orgId, user_id: targetId, status: 'active', disabled_at: null },
        { onConflict: 'organization_id,user_id' },
      ),
  ];
  for (const s of steps) if (s.error) return fail(s.error.message);
  const { data: membership } = await db
    .from('memberships')
    .select('id')
    .eq('organization_id', orgId)
    .eq('user_id', targetId)
    .single();
  if (!membership) return fail('The demo account could not join its organisation.');
  const granted = await db
    .from('membership_roles')
    .upsert({ membership_id: membership.id, role }, { onConflict: 'membership_id,role' });
  if (granted.error) return fail(granted.error.message);
  if (role === 'expert_reviewer') {
    const expert = await db.from('expert_profiles').upsert(
      {
        user_id: targetId,
        qualifications: 'Synthetic demo expert (view-as account)',
        synthetic: true,
      },
      { onConflict: 'user_id' },
    );
    if (expert.error) return fail(expert.error.message);
  }

  const logged = await db
    .from('view_as_events')
    .insert({ actor_id: user.id, target_id: targetId, role });
  if (logged.error) return fail(logged.error.message);

  // Swap this browser's session for the demo account's.
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) return fail(link.error.message);
  if (inDemoView) {
    // Leaving one demo account for another: that session is done with.
    await supabase.auth.signOut({ scope: 'local' });
  } else {
    // Leaving your own account: keep its session for "Back to my account" instead of ending it.
    const { data: own } = await supabase.auth.getSession();
    if (own.session) await keepOwnSession(own.session.refresh_token);
  }
  const signedIn = await supabase.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.data.properties.hashed_token,
  });
  if (signedIn.error) redirect('/sign-in?reason=link');
  redirect('/today');
}

/**
 * Leave the demo account and continue as yourself, with the session you had before switching.
 * Only from a demo account; if your own session has ended meanwhile, you sign in again.
 */
export async function returnToOwnAccount(): Promise<void> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (typeof auth.user?.app_metadata?.view_as !== 'string') redirect('/account');
  const refreshToken = await ownSession();
  await supabase.auth.signOut({ scope: 'local' });
  await forgetOwnSession();
  if (!refreshToken) redirect('/sign-in?next=/account');
  const restored = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (restored.error || !restored.data.session) redirect('/sign-in?next=/account');
  redirect('/account');
}
