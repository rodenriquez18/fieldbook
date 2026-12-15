import { describe, expect, it } from 'vitest';
import { formulaQuantity, outsideTolerance } from './batch';

describe('batch sheet amounts (decision 0006)', () => {
  it('uses the condition own amount, else the recipe amount', () => {
    expect(formulaQuantity({ resin: 12 }, 'resin', 10)).toBe(12);
    expect(formulaQuantity({ resin: 12 }, 'water', 5)).toBe(5);
    expect(formulaQuantity(null, 'water', 5)).toBe(5);
    expect(formulaQuantity({ water: '7' }, 'water', 5)).toBe(5);
  });

  it('flags a charge outside the tolerance, as the database does', () => {
    expect(outsideTolerance(12.2, 12, 2)).toBe(false);
    expect(outsideTolerance(12.24, 12, 2)).toBe(false);
    expect(outsideTolerance(12.25, 12, 2)).toBe(true);
    expect(outsideTolerance(11.7, 12, 2)).toBe(true);
    expect(outsideTolerance(99, 12, null)).toBe(false);
  });
});
