import { describe, expect, it } from 'vitest';
import type { ActiveMembership } from './session';
import { canManagePeople, invitableRoles, isDatafieldAdmin, ownedCompanies } from './permissions';

const m = (
  kind: ActiveMembership['organizationKind'],
  roles: ActiveMembership['roles'],
): ActiveMembership => ({
  id: `${kind}-${roles.join()}`,
  organizationId: kind,
  organizationCode: kind.toUpperCase(),
  organizationName: kind,
  organizationKind: kind,
  roles,
});

describe('UI permissions (the database still decides)', () => {
  it('a Datafield admin manages people and may offer every role that suits the organisation', () => {
    const user = { memberships: [m('datafield', ['admin'])] };
    expect(isDatafieldAdmin(user)).toBe(true);
    expect(canManagePeople(user)).toBe(true);
    expect(invitableRoles(user, 'manufacturer')).toEqual([
      'company_owner',
      'supervisor',
      'operator',
    ]);
    expect(invitableRoles(user, 'expert_partner')).toEqual(['expert_reviewer']);
  });

  it('a company owner may offer only supervisor and operator', () => {
    const user = { memberships: [m('manufacturer', ['company_owner'])] };
    expect(ownedCompanies(user)).toHaveLength(1);
    expect(invitableRoles(user, 'manufacturer')).toEqual(['supervisor', 'operator']);
  });

  it('operators and other staff do not manage people', () => {
    expect(canManagePeople({ memberships: [m('manufacturer', ['operator', 'supervisor'])] })).toBe(
      false,
    );
    expect(canManagePeople({ memberships: [m('datafield', ['data_reviewer'])] })).toBe(false);
  });
});
