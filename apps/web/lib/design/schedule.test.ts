import { describe, expect, it } from 'vitest';
import { toDays, wholeMonths } from './schedule';

describe('storage-test time points (ADR 0009)', () => {
  it('turns weeks and months into days after production', () => {
    expect(toDays(14, 'days')).toBe(14);
    expect(toDays(2, 'weeks')).toBe(14);
    expect([0, 3, 6, 9, 12, 18, 24].map((m) => toDays(m, 'months'))).toEqual([
      0, 91, 183, 274, 365, 548, 730,
    ]);
  });

  it('names the month a day offset stands for, and only then', () => {
    expect(wholeMonths(91)).toBe(3);
    expect(wholeMonths(730)).toBe(24);
    expect(wholeMonths(90)).toBeNull();
    expect(wholeMonths(7)).toBeNull();
  });
});
