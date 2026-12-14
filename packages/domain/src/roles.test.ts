import { describe, expect, it } from 'vitest';
import { ROLES, requiresMfa, roleAllowedIn } from './roles.js';
import { isCommercial, requiresExpertApproval, usesSimulationLedger } from './program-types.js';

describe('roles', () => {
  it('has the nine spec roles including finance', () => {
    expect([...ROLES].sort()).toEqual(
      [
        'admin',
        'company_owner',
        'data_reviewer',
        'expert_reviewer',
        'finance',
        'operator',
        'payment_approver',
        'program_designer',
        'supervisor',
      ].sort(),
    );
  });

  it('keeps Datafield and manufacturer roles apart', () => {
    expect(roleAllowedIn('datafield', 'payment_approver')).toBe(true);
    expect(roleAllowedIn('manufacturer', 'payment_approver')).toBe(false);
    expect(roleAllowedIn('manufacturer', 'operator')).toBe(true);
    expect(roleAllowedIn('datafield', 'operator')).toBe(false);
    expect(roleAllowedIn('expert_partner', 'expert_reviewer')).toBe(true);
    expect(roleAllowedIn('expert_partner', 'admin')).toBe(false);
  });

  it('requires MFA for admins and payment approvers only', () => {
    expect(requiresMfa(['admin'])).toBe(true);
    expect(requiresMfa(['data_reviewer', 'payment_approver'])).toBe(true);
    expect(requiresMfa(['data_reviewer', 'finance'])).toBe(true);
    expect(requiresMfa(['data_reviewer', 'expert_reviewer'])).toBe(false);
    expect(requiresMfa(['operator'])).toBe(false);
  });
});

describe('program types', () => {
  it('only real experiments are commercial; everything else is simulation-only (QA-053)', () => {
    expect(isCommercial('real_experiment')).toBe(true);
    for (const t of ['draft', 'synthetic_demo', 'internal_test'] as const) {
      expect(isCommercial(t)).toBe(false);
      expect(usesSimulationLedger(t)).toBe(true);
    }
    expect(usesSimulationLedger('real_experiment')).toBe(false);
  });

  it('expert approval is mandatory only for real programs (QA-031 rule)', () => {
    expect(requiresExpertApproval('real_experiment')).toBe(true);
    expect(requiresExpertApproval('synthetic_demo')).toBe(false);
  });
});
