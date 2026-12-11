import { ROLES_BY_ORGANIZATION_KIND, type Role } from '@fieldbook/domain';
import type { ActiveMembership, ActiveUser } from './session';

/**
 * What the UI offers. The database decides what is actually allowed (private.may_invite, RLS);
 * these only keep the screens from offering actions that would be refused.
 */
export function isDatafieldAdmin(user: Pick<ActiveUser, 'memberships'>): boolean {
  return user.memberships.some(
    (m) => m.organizationKind === 'datafield' && m.roles.includes('admin'),
  );
}

export function ownedCompanies(user: Pick<ActiveUser, 'memberships'>): ActiveMembership[] {
  return user.memberships.filter(
    (m) => m.organizationKind === 'manufacturer' && m.roles.includes('company_owner'),
  );
}

/** Manufacturers this user manages as company owner or supervisor (capability profile, equipment). */
export function managedCompanies(user: Pick<ActiveUser, 'memberships'>): ActiveMembership[] {
  return user.memberships.filter(
    (m) =>
      m.organizationKind === 'manufacturer' &&
      (m.roles.includes('company_owner') || m.roles.includes('supervisor')),
  );
}

export function canManagePeople(user: Pick<ActiveUser, 'memberships'>): boolean {
  return isDatafieldAdmin(user) || ownedCompanies(user).length > 0;
}

/** Roles this user may offer when inviting into an organisation of the given kind. */
export function invitableRoles(
  user: Pick<ActiveUser, 'memberships'>,
  kind: ActiveMembership['organizationKind'],
): readonly Role[] {
  if (isDatafieldAdmin(user)) return ROLES_BY_ORGANIZATION_KIND[kind];
  return kind === 'manufacturer' ? ['supervisor', 'operator'] : [];
}
