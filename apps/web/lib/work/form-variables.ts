import type { FormVariable } from '@/components/work/field-input';

/** The variable columns a form needs (select these from public.variables). */
export const FORM_VARIABLE_COLUMNS =
  'id, key, name, data_type, unit, alternative_units, target, tolerance, expected_min, expected_max, hard_min, hard_max, choices, config, stage, sort_order';

export interface VariableRow {
  key: string;
  name: string;
  data_type: string;
  unit: string | null;
  alternative_units: string[];
  target: number | null;
  tolerance: number | null;
  expected_min: number | null;
  expected_max: number | null;
  hard_min: number | null;
  hard_max: number | null;
  choices: string[] | null;
  config: unknown;
}

/** A database variable as a form field; `targets` are the run's design-condition targets. */
export function toFormVariable(
  v: VariableRow,
  targets: Record<string, unknown> = {},
): FormVariable {
  const t = targets[v.key];
  return {
    key: v.key,
    name: v.name,
    dataType: v.data_type,
    unit: v.unit,
    alternativeUnits: v.alternative_units,
    target: typeof t === 'number' ? t : v.target,
    tolerance: v.tolerance,
    expectedMin: v.expected_min,
    expectedMax: v.expected_max,
    hardMin: v.hard_min,
    hardMax: v.hard_max,
    choices: v.choices,
    config: (v.config ?? {}) as FormVariable['config'],
  };
}
