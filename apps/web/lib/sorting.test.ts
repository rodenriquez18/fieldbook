import { describe, expect, it } from 'vitest';
import { nextSort, sortFrom, sortParam, sortRows } from './sorting';

const KEYS = ['code', 'status'] as const;
const FALLBACK = { key: 'code' as const, desc: false };

describe('sortFrom', () => {
  it('reads an allowed key, ascending or descending', () => {
    expect(sortFrom('status', KEYS, FALLBACK)).toEqual({ key: 'status', desc: false });
    expect(sortFrom('-status', KEYS, FALLBACK)).toEqual({ key: 'status', desc: true });
  });
  it('falls back for missing or unknown keys', () => {
    expect(sortFrom(undefined, KEYS, FALLBACK)).toEqual(FALLBACK);
    expect(sortFrom('-secret_column', KEYS, FALLBACK)).toEqual(FALLBACK);
    expect(sortFrom(['status', 'code'], KEYS, FALLBACK)).toEqual({ key: 'status', desc: false });
  });
});

describe('nextSort and sortParam', () => {
  it('flips the current key and starts others ascending', () => {
    expect(sortParam(nextSort({ key: 'code', desc: false }, 'code'))).toBe('-code');
    expect(sortParam(nextSort({ key: 'code', desc: true }, 'status'))).toBe('status');
  });
});

describe('sortRows', () => {
  const rows = [
    { code: 'R010', n: 3 },
    { code: 'R002', n: null },
    { code: 'R001', n: 1 },
  ];
  it('sorts codes naturally and keeps nulls last in both directions', () => {
    expect(sortRows(rows, { key: 'code', desc: false }, (r) => r.code).map((r) => r.code)).toEqual([
      'R001',
      'R002',
      'R010',
    ]);
    expect(sortRows(rows, { key: 'n', desc: true }, (r) => r.n).map((r) => r.code)).toEqual([
      'R010',
      'R001',
      'R002',
    ]);
  });
});
