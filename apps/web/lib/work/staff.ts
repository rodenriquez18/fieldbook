import type { Role } from '@fieldbook/domain';
import type { ActiveUser } from '@/lib/auth/session';

/** Datafield roles of the signed-in user (the database checks them again on every action). */
export function datafieldRoles(user: Pick<ActiveUser, 'memberships'>): readonly Role[] {
  return user.memberships.filter((m) => m.organizationKind === 'datafield').flatMap((m) => m.roles);
}

export const canDesign = (r: readonly Role[]) =>
  r.includes('admin') || r.includes('program_designer');
export const canReview = (r: readonly Role[]) => r.includes('admin') || r.includes('data_reviewer');
export const canVerifyAsExpert = (r: readonly Role[]) => r.includes('expert_reviewer');
