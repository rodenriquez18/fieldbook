import { describe, expect, it } from 'vitest';
import {
  VIEW_AS_ROLES,
  viewAsAllowed,
  viewAsEmail,
  viewAsEnvironment,
  viewAsRoleOf,
} from './roles';

describe('demo role viewer', () => {
  it('works only on synthetic-only environments, never when APP_ENV is unset', () => {
    expect(viewAsEnvironment('demo')).toBe(true);
    expect(viewAsEnvironment('local')).toBe(true);
    expect(viewAsEnvironment('staging')).toBe(false);
    expect(viewAsEnvironment('production')).toBe(false);
    expect(viewAsEnvironment(undefined)).toBe(false);
  });

  it('has one reserved address per role, and reads the role back', () => {
    for (const { role } of VIEW_AS_ROLES) {
      expect(viewAsEmail(role)).toMatch(/@demo\.fieldbook\.example\.test$/);
      expect(viewAsRoleOf(viewAsEmail(role))).toBe(role);
    }
    expect(viewAsRoleOf('someone@example.com')).toBeNull();
  });

  it('never offers the admin role', () => {
    expect(VIEW_AS_ROLES.map((r) => r.role)).not.toContain('admin');
  });

  it('on the demo site, refuses while the database holds any real program', () => {
    expect(viewAsAllowed('demo', 0)).toBe(true);
    expect(viewAsAllowed('demo', 1)).toBe(false);
    expect(viewAsAllowed('production', 0)).toBe(false);
    expect(viewAsAllowed('staging', 0)).toBe(false);
    expect(viewAsAllowed(undefined, 0)).toBe(false);
  });
});
