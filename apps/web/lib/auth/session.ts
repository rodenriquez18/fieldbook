import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { requiresMfa, type Role } from '@fieldbook/domain';
import { createClient } from '@/lib/supabase/server';
import { activeMemberships } from './memberships';

export interface ActiveMembership {
  readonly id: string;
  readonly organizationId: string;
  readonly organizationCode: string;
  readonly organizationName: string;
  readonly organizationKind: 'datafield' | 'manufacturer' | 'expert_partner';
  readonly roles: readonly Role[];
}

export interface ActiveUser {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly memberships: readonly ActiveMembership[];
}

/**
 * The gate for every app page (spec: Users, roles and access, rule 5; QA-003): the user must be
 * verified by Supabase Auth, their account active, and at least one membership active. Otherwise
 * they are signed out at once and told why. RLS enforces the same rules on every query.
 */
// Shared by the layout and the page within one request (React cache), so the checks run once.
export const requireActiveUser = cache(async (): Promise<ActiveUser> => {
  const supabase = await createClient();
  // getClaims() verifies the session's signed token (locally with the project's signing keys, or
  // with Supabase Auth where the project still signs with a shared secret). Never getSession().
  const { data: claims } = await supabase.auth.getClaims();
  const user = claims?.claims.sub ? { id: claims.claims.sub } : null;
  if (!user) redirect('/sign-in');

  const [{ data: profile }, memberships] = await Promise.all([
    supabase.from('profiles').select('email, full_name, is_active').eq('id', user.id).maybeSingle(),
    activeMemberships(user.id),
  ]);

  const active = memberships.flatMap((m) =>
    m.organizations
      ? [
          {
            id: m.id,
            organizationId: m.organizations.id,
            organizationCode: m.organizations.code,
            organizationName: m.organizations.name,
            organizationKind: m.organizations.kind,
            roles: m.membership_roles.map((r) => r.role),
          },
        ]
      : [],
  );

  if (!profile?.is_active || active.length === 0) {
    // Turned away here too; the proxy does the sign-out itself on the next real page load, with
    // the reason kept, so a background request can never sign the person out silently.
    redirect('/sign-in?reason=disabled');
  }

  // Admins and payment approvers must have passed a second factor in this session (rule 4).
  // The database enforces the same for admin powers (private.is_datafield_admin requires aal2).
  if (requiresMfa(active.flatMap((m) => m.roles))) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== 'aal2') redirect('/mfa');
  }

  return { id: user.id, email: profile.email, fullName: profile.full_name, memberships: active };
});
