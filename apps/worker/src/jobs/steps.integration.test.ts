/**
 * Steps in releases (ADR 0009) against a real local Supabase: the loader reads the steps recorded
 * on included runs, moves their times to the server's clock with the device's offset, and a recipe
 * step with timing or fields carries them. Synthetic data only.
 * Needs SUPABASE_URL and SUPABASE_SECRET_KEY (scripts/local-supabase-env.sh prints them).
 */
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { loadBatch, loadRunEquipment, loadStepSensors, loadSteps } from './release-v2.js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for integration tests');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = { id: string };

async function one(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Row> {
  const { data, error } = await q;
  if (error || data === null) throw new Error(error?.message ?? 'no data');
  return (Array.isArray(data) ? data[0] : data) as Row;
}

describe('release steps against Supabase', () => {
  it('loads recorded steps on the server clock, and step timing in the recipe', async () => {
    const tag = randomBytes(3).toString('hex');
    const user = await db.auth.admin.createUser({
      email: `steps-${tag}@example.test`,
      email_confirm: true,
    });
    if (user.error) throw user.error;
    const uid = user.data.user.id;
    const program = await one(
      db
        .from('programs')
        .insert({
          code: String(100 + (randomBytes(2).readUInt16BE() % 900)),
          name: `Steps loader ${tag}`,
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
        .insert({ protocol_version_id: version.id, code: 'C1' })
        .select('id')
        .single(),
    );
    await one(
      db
        .from('formula_ingredients')
        .insert({
          protocol_version_id: version.id,
          key: 'powder',
          name: 'Powder',
          unit: 'kg',
          quantity: 9,
        })
        .select('id'),
    );
    const dry = await one(
      db
        .from('process_steps')
        .insert({
          protocol_version_id: version.id,
          step_number: 1,
          instruction: 'Dry mix',
          title: 'Dry mix',
          timed: true,
          planned_seconds: 120,
          variable_keys: ['squeeze_done', 'mixer_speed'],
        })
        .select('id')
        .single(),
    );
    await one(
      db
        .from('process_steps')
        .insert({ protocol_version_id: version.id, step_number: 2, instruction: 'Clean the bowl' })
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
    // The device clock ran 30 s ahead of the server's.
    await one(
      db
        .from('run_step_records')
        .insert({
          run_id: run.id,
          step_id: dry.id,
          started_at: '2026-12-01T08:00:30.000Z',
          ended_at: '2026-12-01T08:02:35.000Z',
          device_offset_ms: 30000,
          note: 'Small lumps',
          request_id: crypto.randomUUID(),
          recorded_by: uid,
        })
        .select('id'),
    );

    const steps = await loadSteps(db, [run.id], new Map([[run.id, 'R001']]));
    expect(steps).toEqual([
      {
        runCode: 'R001',
        step: 1,
        title: 'Dry mix',
        timed: true,
        plannedSeconds: 120,
        startedAt: '2026-12-01T08:00:00.000Z',
        endedAt: '2026-12-01T08:02:05.000Z',
        deviceOffsetMs: 30000,
        note: 'Small lumps',
      },
    ]);
    expect(await loadSteps(db, [], new Map())).toEqual([]);

    // A temperature logger, one reading every 15 s from 08:00:00 to 08:03:00 on the run's clock.
    const variable = await one(
      db
        .from('variables')
        .insert({
          protocol_version_id: version.id,
          key: 'bowl_temp',
          name: 'Bowl temperature',
          role: 'observed',
          data_type: 'number',
          unit: '°C',
          stage: 'production',
        })
        .select('id')
        .single(),
    );
    const org = await one(
      db
        .from('organizations')
        .insert({ kind: 'manufacturer', code: `MFR-S${tag.toUpperCase()}`, name: `Steps ${tag}` })
        .select('id')
        .single(),
    );
    const logger = await one(
      db.from('equipment').insert({ organization_id: org.id, name: 'Probe' }).select('id').single(),
    );
    const file = await one(
      db
        .from('instrument_files')
        .insert({
          run_id: run.id,
          equipment_id: logger.id,
          storage_path: `x/${tag}.csv`,
          file_name: 'probe.csv',
          mime_type: 'text/csv',
          byte_size: 10,
          sha256: '0'.repeat(64),
          request_id: crypto.randomUUID(),
          status: 'parsed',
          received_at: new Date().toISOString(),
          parsed_at: new Date().toISOString(),
        })
        .select('id')
        .single(),
    );
    const series = await one(
      db
        .from('measurement_series')
        .insert({
          run_id: run.id,
          variable_id: variable.id,
          instrument_file_id: file.id,
          unit: '°C',
          reading_count: 13,
          started_at: '2026-12-01T08:00:00Z',
          ended_at: '2026-12-01T08:03:00Z',
          min_value: 20,
          max_value: 32,
          mean_value: 26,
        })
        .select('id')
        .single(),
    );
    const { error: readingsError } = await db.from('readings').insert(
      Array.from({ length: 13 }, (_, i) => ({
        series_id: series.id,
        read_at: new Date(Date.parse('2026-12-01T08:00:00Z') + i * 15000).toISOString(),
        value: 20 + i,
      })),
    );
    if (readingsError) throw readingsError;
    expect(await loadStepSensors(db, [run.id], new Map([[run.id, 'R001']]))).toEqual([
      {
        runCode: 'R001',
        step: 1,
        variableKey: 'bowl_temp',
        unit: '°C',
        readings: 9,
        min: '20',
        max: '28',
        mean: '24',
        atEnd: '28',
        secondsFromEnd: '5',
      },
    ]);

    // A charge makes the recipe part of the batch; the timed step carries its timing and fields,
    // the plain one stays as before.
    await one(
      db
        .from('batch_charges')
        .insert({
          run_id: run.id,
          ingredient_id: (
            await one(
              db
                .from('formula_ingredients')
                .select('id')
                .eq('protocol_version_id', version.id)
                .single(),
            )
          ).id,
          formula_quantity: 9,
          quantity: 9,
          unit: 'kg',
          lot_number: 'P-1',
          recorded_by: uid,
        })
        .select('id'),
    );
    const batch = await loadBatch(
      db,
      [run.id],
      new Map([[run.id, 'R001']]),
      [version.id],
      new Map([[version.id, 1]]),
    );
    const recipeSteps = [...(batch.recipes[0]?.steps ?? [])].sort((a, b) => a.n - b.n);
    expect(recipeSteps).toEqual([
      {
        n: 1,
        instruction: 'Dry mix',
        equipment: null,
        title: 'Dry mix',
        timed: true,
        plannedSeconds: 120,
        fields: ['mixer_speed', 'squeeze_done'],
      },
      { n: 2, instruction: 'Clean the bowl', equipment: null },
    ]);

    // The probe scanned onto the run (ADR 0009): no company name or serial goes into the release.
    await one(
      db
        .from('run_equipment')
        .insert({
          run_id: run.id,
          equipment_id: logger.id,
          scan_method: 'camera',
          calibrated: false,
          attached_by: uid,
          attached_at: '2026-12-01T07:55:00Z',
        })
        .select('run_id'),
    );
    expect(await loadRunEquipment(db, [run.id], new Map([[run.id, 'R001']]))).toEqual([
      {
        runCode: 'R001',
        equipmentType: '',
        model: '',
        owner: 'partner',
        calibrated: false,
        scanMethod: 'camera',
        attachedAt: '2026-12-01T07:55:00.000Z',
      },
    ]);
  });
});
