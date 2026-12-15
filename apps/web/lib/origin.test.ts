import { describe, expect, it } from 'vitest';
import { trustedOrigin } from './origin';

const vercel = {
  VERCEL_URL: 'fieldbook-abc123.vercel.app',
  VERCEL_BRANCH_URL: 'fieldbook-git-main.vercel.app',
  VERCEL_PROJECT_PRODUCTION_URL: 'fieldbook.example.test',
};

describe('trustedOrigin (Host-header injection)', () => {
  it('keeps local hosts for development and tests', () => {
    expect(trustedOrigin({ host: 'localhost:3000', proto: null }, vercel)).toBe(
      'http://localhost:3000',
    );
    expect(trustedOrigin({ host: '127.0.0.1:3000', proto: 'http' }, {})).toBe(
      'http://127.0.0.1:3000',
    );
  });

  it('keeps hosts Vercel reports for this deployment, always over https', () => {
    expect(trustedOrigin({ host: 'fieldbook.example.test', proto: 'http' }, vercel)).toBe(
      'https://fieldbook.example.test',
    );
    expect(trustedOrigin({ host: 'fieldbook-git-main.vercel.app', proto: null }, vercel)).toBe(
      'https://fieldbook-git-main.vercel.app',
    );
  });

  it('never puts a forged host in a link', () => {
    expect(trustedOrigin({ host: 'evil.example', proto: 'https' }, vercel)).toBe(
      'https://fieldbook.example.test',
    );
    expect(
      trustedOrigin(
        { host: 'evil.example', proto: 'https' },
        { APP_URL: 'https://app.example.test/x' },
      ),
    ).toBe('https://app.example.test');
    expect(trustedOrigin({ host: 'localhost.evil.example', proto: 'https' }, vercel)).toBe(
      'https://fieldbook.example.test',
    );
  });

  it('with nothing configured, uses only a well-formed host', () => {
    expect(trustedOrigin({ host: 'preview.internal:8080', proto: null }, {})).toBe(
      'https://preview.internal:8080',
    );
    expect(() => trustedOrigin({ host: 'bad host/"><', proto: null }, {})).toThrow();
    expect(() => trustedOrigin({ host: null, proto: null }, {})).toThrow();
  });
});
