import { describe, expect, it } from 'vitest';
import { valuesSchema } from './entry-schema';

describe('recorded values sent by the forms', () => {
  it('keeps the unit of a value typed in an alternative unit (regression)', () => {
    const r = valuesSchema.parse({ temp: { value: 77, unit: '°F' } });
    expect(r.temp).toEqual({ value: 77, unit: '°F' });
  });

  it('accepts multiple-choice and table answers (regression)', () => {
    expect(
      valuesSchema.safeParse({
        defects: { value: ['blister', 'crack'] },
        formulation: {
          value: [
            { ingredient: 'Resin', percent: 60 },
            { ingredient: 'Pigment', percent: 40 },
          ],
        },
      }).success,
    ).toBe(true);
  });

  it('keeps the instrument a value was read from (M9)', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(valuesSchema.parse({ temp: { value: 25, equipment_id: id } }).temp?.equipment_id).toBe(
      id,
    );
    expect(valuesSchema.safeParse({ temp: { value: 25, equipment_id: 'mixer' } }).success).toBe(
      false,
    );
  });

  it('refuses malformed keys and values', () => {
    expect(valuesSchema.safeParse({ 'Bad Key': { value: 1 } }).success).toBe(false);
    expect(valuesSchema.safeParse({ temp: { value: { nested: true } } }).success).toBe(false);
  });
});
