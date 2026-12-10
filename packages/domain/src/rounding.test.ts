import { describe, expect, it } from 'vitest';
import { divideHalfEven } from './rounding.js';

describe('divideHalfEven', () => {
  it.each([
    [5n, 2n, 2n], // 2.5 -> 2 (tie to even)
    [7n, 2n, 4n], // 3.5 -> 4
    [-5n, 2n, -2n], // -2.5 -> -2
    [-7n, 2n, -4n],
    [10n, 4n, 2n], // 2.5 -> 2
    [14n, 4n, 4n], // 3.5 -> 4
    [1n, 3n, 0n], // 0.333 -> 0
    [2n, 3n, 1n], // 0.667 -> 1
    [9n, 3n, 3n], // exact
    [5n, -2n, -2n], // negative denominator
  ])('%s / %s = %s', (n, d, expected) => {
    expect(divideHalfEven(n, d)).toBe(expected);
  });

  it('refuses division by zero', () => {
    expect(() => divideHalfEven(1n, 0n)).toThrow(RangeError);
  });

  it('is exact for amounts far beyond float precision', () => {
    // 370 370 367 037 037 036 703 / 4 = …175.75 -> …176 (checked independently with Python's Fraction)
    expect(divideHalfEven(123_456_789_012_345_678_901n * 3n, 4n)).toBe(92_592_591_759_259_259_176n);
  });
});
