/**
 * Batch sheets in releases (decision 0006) against a real local Supabase: the loader reads the
 * current charges of the included runs, where each lot came from, whether a certificate of
 * analysis is on file, and each version's recipe. Synthetic data only.
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (scripts/local-supabase-env.sh prints them).
 */
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { loadBatch } from './release-v2.js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for integration tests');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = { id: string; key?: string };

async function one(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Row> {
  const { data, error } = await q;
  if (error || data === null) throw new Error(error?.message ?? 'no data');
  return (Array.isArray(data) ? data[0] : data) as Row;
}

async function many(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Row[]> {
  const { data, error } = await q;
  if (error || data === null) throw new Error(error?.message ?? 'no data');
  return data as Row[];
}

describe('release batch sheets against Supabase', () => {
  it('loads the current charges, lot lineage and recipe of included runs', async () => {
    const tag = randomBytes(3).toString('hex');
    const user = await db.auth.admin.createUser({
      email: `batch-${tag}@example.test`,
      email_confirm: true,
    });
    if (user.error) throw user.error;
    const uid = user.data.user.id;
    const program = await one(
      db
        .from('programs')
        .insert({
          code: String(100 + (randomBytes(2).readUInt16BE() % 900)),
          name: `Batch loader ${tag}`,
          program_type: 'synthetic',
          status: 'active',
        })
        .select('id')
        .single(),
    );
    const version = await one(
      db
        .from('protocol_versions')
        .insert({ program_id: program.id, version: 1 })
        .select('id')
        .single(),
    );
    const condition = await one(
      db
        .from('design_conditions')
        .insert({ protocol_version_id: version.id, code: 'C1', formula: { resin: 12 } })
        .select('id')
        .single(),
    );
    const [resin, water] = await many(
      db
        .from('formula_ingredients')
        .insert([
          {
            protocol_version_id: version.id,
            key: 'resin',
            name: 'Resin',
            unit: 'kg',
            quantity: 10,
            tolerance_pct: 2,
          },
          { protocol_version_id: version.id, key: 'water', name: 'Water', unit: 'kg', quantity: 5 },
        ])
        .select('id, key')
        .order('key'),
    );
    await one(
      db
        .from('process_steps')
        .insert({ protocol_version_id: version.id, step_number: 1, instruction: 'Mix 10 min' })
        .select('id'),
    );
    const org = await one(
      db
        .from('organizations')
        .insert({
          kind: 'manufacturer',
          code: `MFR-${tag.toUpperCase()}`,
          name: `Synthetic ${tag}`,
        })
        .select('id')
        .single(),
    );
    const receipt = await one(
      db
        .from('material_receipts')
        .insert({
          organization_id: org.id,
          source: 'supplier',
          supplier_name: 'Synthetic Chem Co',
          material_name: 'Resin',
          lot_number: `L-${tag}`,
          quantity: 25,
          unit: 'kg',
          received_on: '2026-12-01',
          condition: 'conforming',
          recorded_by: uid,
        })
        .select('id')
        .single(),
    );
    await one(
      db
        .from('material_receipt_files')
        .insert({
          receipt_id: receipt.id,
          kind: 'coa',
          storage_path: `${org.id}/${tag}-coa.pdf`,
          file_name: 'coa.pdf',
          mime_type: 'application/pdf',
          byte_size: 10,
          sha256: '0'.repeat(64),
          received_at: new Date().toISOString(),
          uploaded_by: uid,
        })
        .select('id'),
    );
    const run = await one(
      db
        .from('runs')
        .insert({
          program_id: program.id,
          protocol_version_id: version.id,
          design_condition_id: condition.id,
          run_number: 1,
        })
        .select('id')
        .single(),
    );
    if (!resin || !water) throw new Error('ingredients');
    const charge = (ingredient: string, quantity: number, extra: Record<string, unknown>) => ({
      run_id: run.id,
      ingredient_id: ingredient,
      formula_quantity: ingredient === resin.id ? 12 : 5,
      quantity,
      unit: 'kg',
      recorded_by: uid,
      ...extra,
    });
    const old = await one(
      db
        .from('batch_charges')
        .insert(charge(water.id, 6, { lot_number: 'TAP-1' }))
        .select('id')
        .single(),
    );
    await one(
      db
        .from('batch_charges')
        .insert([
          charge(resin.id, 13, {
            lot_number: `L-${tag}`,
            material_receipt_id: receipt.id,
            outside_tolerance: true,
            note: 'extra to reach viscosity',
          }),
        ])
        .select('id'),
    );
    const fixed = await one(
      db
        .from('batch_charges')
        .insert(
          charge(water.id, 5, {
            lot_number: 'TAP-2',
            correction_reason: 'misread',
            run_revision: 2,
          }),
        )
        .select('id')
        .single(),
    );
    await one(
      db.from('batch_charges').update({ superseded_by: fixed.id }).eq('id', old.id).select('id'),
    );

    const batch = await loadBatch(
      db,
      [run.id],
      new Map([[run.id, 'R001']]),
      [version.id],
      new Map([[version.id, 1]]),
    );
    const byKey = new Map(batch.charges.map((c) => [c.ingredientKey, c]));
    expect(batch.charges).toHaveLength(2);
    expect(byKey.get('resin')).toMatchObject({
      runCode: 'R001',
      formulaQuantity: '12',
      quantity: '13',
      outsideTolerance: true,
      lot: `L-${tag}`,
      lotSource: 'supplier',
      receivedOn: '2026-12-01',
      certificateOfAnalysis: true,
      corrected: false,
    });
    expect(byKey.get('water')).toMatchObject({
      lot: 'TAP-2',
      lotSource: 'typed',
      certificateOfAnalysis: false,
      corrected: true,
    });
    expect(batch.recipes).toEqual([
      expect.objectContaining({
        version: 1,
        steps: [{ n: 1, instruction: 'Mix 10 min', equipment: null }],
      }),
    ]);
    expect(batch.recipes[0]?.ingredients.find((i) => i.key === 'resin')?.byCondition).toEqual({
      C1: '12',
    });
    expect(await loadBatch(db, [], new Map(), [version.id], new Map())).toEqual({
      recipes: [],
      charges: [],
    });
  });
});
