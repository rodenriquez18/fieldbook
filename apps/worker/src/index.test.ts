import { describe, expect, it } from 'vitest';
import { describeWorker } from './index.js';

describe('describeWorker', () => {
  it('reports readiness with the environment and spec version', () => {
    expect(describeWorker({ APP_ENV: 'staging' })).toBe(
      'fieldbook-worker ready (env=staging, spec=3.2)',
    );
  });

  it('refuses to start without APP_ENV', () => {
    expect(() => describeWorker({})).toThrow(/APP_ENV/);
  });
});
