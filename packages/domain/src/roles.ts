import { z } from 'zod';

/** Membership roles (spec: Users, roles and access; finance added Dec 10). */
export const DATAFIELD_ROLES = [
  'admin',
  'program_designer',
  'data_reviewer',
  'expert_reviewer',
  'payment_approver',
  'finance',
] as const;

export const MANUFACTURER_ROLES = ['company_owner', 'supervisor', 'operator'] as const;

export const ROLES = [...DATAFIELD_ROLES, ...MANUFACTURER_ROLES] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ORGANIZATION_KINDS = ['datafield', 'manufacturer', 'expert_partner'] as const;
export const organizationKindSchema = z.enum(ORGANIZATION_KINDS);
export type OrganizationKind = z.infer<typeof organizationKindSchema>;

/**
 * Which roles a membership in each kind of organisation may hold. A contracted expert's own
 * organisation can only grant `expert_reviewer`.
 */
export const ROLES_BY_ORGANIZATION_KIND: Record<OrganizationKind, readonly Role[]> = {
  datafield: DATAFIELD_ROLES,
  manufacturer: MANUFACTURER_ROLES,
  expert_partner: ['expert_reviewer'],
};

export function roleAllowedIn(kind: OrganizationKind, role: Role): boolean {
  return ROLES_BY_ORGANIZATION_KIND[kind].includes(role);
}

/** Roles that must use multi-factor authentication (spec: invite-only access, step 4). */
// Finance added Dec 14, 2026 at Rod's request: finance records where money went.
export const MFA_REQUIRED_ROLES: readonly Role[] = ['admin', 'payment_approver', 'finance'];

export function requiresMfa(roles: readonly Role[]): boolean {
  return roles.some((r) => MFA_REQUIRED_ROLES.includes(r));
}
