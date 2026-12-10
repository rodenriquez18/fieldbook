import { describe, expect, it } from 'vitest';
import { isSyntheticEnvironment } from '@/components/shell/synthetic-env';

describe('isSyntheticEnvironment', () => {
  it('marks demo and local (and an unset environment) as synthetic', () => {
    expect(isSyntheticEnvironment('demo')).toBe(true);
    expect(isSyntheticEnvironment('local')).toBe(true);
    expect(isSyntheticEnvironment(undefined)).toBe(true);
  });
  it('does not mark staging or production', () => {
    expect(isSyntheticEnvironment('staging')).toBe(false);
    expect(isSyntheticEnvironment('production')).toBe(false);
  });
});
