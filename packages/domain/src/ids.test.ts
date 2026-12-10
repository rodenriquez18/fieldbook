import { describe, expect, it } from 'vitest';
import { formatSampleCode, isSampleCode, parseSampleCode } from './ids.js';

describe('sample codes', () => {
  it('formats the spec example', () => {
    expect(formatSampleCode({ program: 1, run: 3, sample: 1 })).toBe('FB-001-R003-S01');
    expect(formatSampleCode({ program: 0, run: 1, sample: 1 })).toBe('FB-000-R001-S01');
  });

  it('widens instead of overflowing', () => {
    expect(formatSampleCode({ program: 1, run: 1234, sample: 105 })).toBe('FB-001-R1234-S105');
  });

  it('round-trips', () => {
    for (const parts of [
      { program: 0, run: 1, sample: 1 },
      { program: 42, run: 999, sample: 99 },
      { program: 1000, run: 1000, sample: 100 },
    ]) {
      expect(parseSampleCode(formatSampleCode(parts))).toEqual(parts);
    }
  });

  it.each([
    'FB-001-R003-S1', // sample too short
    'FB-01-R003-S01', // program too short
    'fb-001-r003-s01', // lowercase
    'FB-001-R000-S01', // run 0
    'FB-001-R003-S00', // sample 0
    'FB-001-R0003-S01', // non-canonical extra zero
    'FB-001-R003-S01 ', // trailing space
    'FB-001-R003',
    '',
  ])('rejects %j', (code) => {
    expect(parseSampleCode(code)).toBeNull();
    expect(isSampleCode(code)).toBe(false);
  });

  it('refuses invalid numbers when generating', () => {
    expect(() => formatSampleCode({ program: 1, run: 0, sample: 1 })).toThrow(RangeError);
    expect(() => formatSampleCode({ program: 1, run: 1, sample: 0 })).toThrow(RangeError);
    expect(() => formatSampleCode({ program: -1, run: 1, sample: 1 })).toThrow(RangeError);
    expect(() => formatSampleCode({ program: 1.5, run: 1, sample: 1 })).toThrow(RangeError);
  });
});
