import { describe, expect, it } from 'vitest';
import { APP_ENVIRONMENTS, parseAppEnvironment } from './environment.js';

describe('parseAppEnvironment', () => {
  it.each(APP_ENVIRONMENTS)('accepts %s', (env) => {
    expect(parseAppEnvironment(env)).toBe(env);
  });

  it('rejects a missing value instead of defaulting', () => {
    expect(() => parseAppEnvironment(undefined)).toThrow(/APP_ENV must be one of/);
  });

  it.each(['', 'prod', 'PRODUCTION', 'demo '])('rejects %j', (value) => {
    expect(() => parseAppEnvironment(value)).toThrow(/APP_ENV must be one of/);
  });
});
