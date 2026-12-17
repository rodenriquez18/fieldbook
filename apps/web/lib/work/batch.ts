import type { createClient } from '@/lib/supabase/server';

type Client = Awaited<ReturnType<typeof createClient>>;

/** One ingredient of a run's recipe, with the formula amount for the run's condition. */
export interface BatchIngredient {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly unit: string;
  readonly formulaQuantity: number;
  readonly tolerancePct: number | null;
  readonly specification: string;
  /** Every lot charged needs its supplier certificate on file (ADR 0009). */
  readonly coaRequired?: boolean;
}

/** A received lot the company can charge (conforming, or non-conforming and resolved by Tenkara). */
export interface ChargeableLot {
  readonly receiptId: string;
  readonly lot: string;
  readonly label: string;
}

/** The formula amount for a condition: its own amount when it sets one, else the recipe's. */
export function formulaQuantity(formula: unknown, key: string, recipe: number): number {
  const own = (formula ?? {}) as Record<string, unknown>;
  return typeof own[key] === 'number' ? (own[key] as number) : recipe;
}

/** True when the charged amount is outside the formula amount ± tolerance (no tolerance: never). */
export function outsideTolerance(
  charged: number,
  formula: number,
  tolerancePct: number | null,
): boolean {
  if (tolerancePct === null) return false;
  return Math.abs(charged - formula) > (formula * tolerancePct) / 100 + 1e-9;
}

export async function loadIngredients(
  supabase: Client,
  versionId: string,
  formula: unknown,
): Promise<BatchIngredient[]> {
  const { data } = await supabase
    .from('formula_ingredients')
    .select('id, key, name, unit, quantity, tolerance_pct, specification, coa_required')
    .eq('protocol_version_id', versionId)
    .order('sort_order')
    .order('key');
  return (data ?? []).map((i) => ({
    id: i.id,
    key: i.key,
    name: i.name,
    unit: i.unit,
    formulaQuantity: formulaQuantity(formula, i.key, Number(i.quantity)),
    tolerancePct: i.tolerance_pct === null ? null : Number(i.tolerance_pct),
    specification: i.specification,
    coaRequired: i.coa_required,
  }));
}

export async function loadChargeableLots(
  supabase: Client,
  organizationId: string,
): Promise<ChargeableLot[]> {
  const { data } = await supabase
    .from('material_receipts')
    .select('id, material_name, lot_number, received_on, condition, resolved_at')
    .eq('organization_id', organizationId)
    .order('received_on', { ascending: false })
    .limit(200);
  return (data ?? [])
    .filter((r) => r.condition === 'conforming' || r.resolved_at !== null)
    .map((r) => ({
      receiptId: r.id,
      lot: r.lot_number,
      label: `${r.lot_number} · ${r.material_name} · ${r.received_on}`,
    }));
}
