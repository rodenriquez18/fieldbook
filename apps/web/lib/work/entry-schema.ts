import { z } from 'zod';

/**
 * One recorded value as the forms send it (components/work/field-input `toEntry`): the value in any
 * supported field type, the unit when an allowed alternative unit was entered (the database
 * converts it and keeps the original), a note, and the instrument it was read from (M9).
 * Regression: the unit used to be stripped here, so a value typed in an alternative unit was stored
 * as if in the base unit; multiple-choice and table answers were refused.
 */
const cell = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);
export const entrySchema = z.object({
  value: z.union([
    z.number(),
    z.boolean(),
    z.string().max(10000),
    z.array(z.string().max(500)).max(100),
    z.array(z.record(z.string().max(100), cell)).max(200),
  ]),
  unit: z.string().max(40).optional(),
  note: z.string().max(2000).optional(),
  equipment_id: z.string().uuid().optional(),
});
export const valuesSchema = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), entrySchema);
