import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  applyRedactions,
  buildRelease,
  buildReleaseV2,
  checkRelease,
  RELEASE_GENERATOR_V2,
  RELEASE_GENERATOR_VERSION,
  type BuiltRelease,
  type Redaction,
  type ReleaseSnapshot,
  type ReleaseSnapshotV2,
  type RunEquipmentV2,
  type RunStepV2,
  type StepSensorV2,
} from '@fieldbook/domain';
import type { JobHandler } from '../runner.js';
import { loadSnapshot } from './release.js';

/**
 * release.build and release.rebuild for generator v2 (spec: Dataset Studio). The build input is
 * pinned: the snapshot (source revision of every run, every value, the scrubbed photo and
 * attachment bytes) is stored beside the release, so a rebuild with the release's own generator
 * version gives the same files and checksums, whatever happened to the records since (QA-036,
 * QA-055). Automatic checks run on every build and are recorded with it (QA-018, QA-019, QA-049).
 */
type Row = Record<string, unknown>;

async function rows(
  q: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  what: string,
) {
  const { data, error } = await q;
  if (error) throw new Error(`loading ${what} failed: ${error.message}`);
  return (data ?? []) as Row[];
}
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const iso = (v: unknown): string => new Date(String(v)).toISOString();

/** JSON with byte arrays as base64, for the pinned build input. */
export function encodeSnapshot(s: unknown): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify(s, (_k, v: unknown) =>
      v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : v,
    ),
  );
}
export function decodeSnapshot<T>(bytes: Uint8Array): T {
  return JSON.parse(new TextDecoder().decode(bytes), (_k, v: unknown) =>
    v && typeof v === 'object' && '$b64' in v
      ? new Uint8Array(Buffer.from(String((v as { $b64: string }).$b64), 'base64'))
      : v,
  ) as T;
}

export async function loadSnapshotV2(
  db: SupabaseClient,
  releaseId: string,
): Promise<ReleaseSnapshotV2> {
  // Version 1's loader gives runs, samples, observations, evidence, annotations and predictions.
  const base: ReleaseSnapshot = await loadSnapshot(db, releaseId);
  const [release] = await rows(
    db.from('dataset_releases').select('*').eq('id', releaseId),
    'release',
  );
  if (!release) throw new Error(`release ${releaseId} not found`);
  const runs = await rows(
    db
      .from('runs')
      .select('id, code, protocol_version_id')
      .eq('program_id', String(release.program_id)),
    'runs',
  );
  const items = await rows(
    db.from('release_items').select('run_id, included').eq('release_id', releaseId),
    'items',
  );
  const includedIds = items.filter((i) => i.included).map((i) => String(i.run_id));
  const versionIds = [...new Set(runs.map((r) => String(r.protocol_version_id)))];
  const versions = await rows(
    db.from('protocol_versions').select('*').in('id', versionIds),
    'protocol versions',
  );
  const versionNumber = new Map(versions.map((v) => [String(v.id), Number(v.version)]));
  const usedVersionIds = [
    ...new Set(
      runs
        .filter((r) => includedIds.includes(String(r.id)))
        .map((r) => String(r.protocol_version_id)),
    ),
  ];
  const protocols = [];
  for (const vid of usedVersionIds.length ? usedVersionIds : versionIds.slice(0, 1)) {
    const v = versions.find((x) => String(x.id) === vid);
    if (!v) continue;
    const [variables, conditions, groups, templates] = await Promise.all([
      rows(db.from('variables').select('*').eq('protocol_version_id', vid), 'variables'),
      rows(db.from('design_conditions').select('*').eq('protocol_version_id', vid), 'conditions'),
      rows(db.from('sample_groups').select('*').eq('protocol_version_id', vid), 'sample groups'),
      rows(
        db.from('observation_templates').select('*').eq('protocol_version_id', vid),
        'templates',
      ),
    ]);
    protocols.push({
      version: Number(v.version),
      acceptanceCriteria: String(v.acceptance_criteria),
      safetyStop: String(v.safety_stop),
      photoProtocol: String(v.photo_protocol),
      variables: variables.map((x) => ({
        key: String(x.key),
        name: String(x.name),
        role: String(x.role),
        dataType: String(x.data_type),
        unit: str(x.unit),
        stage: String(x.stage),
        method: String(x.method),
        target: str(x.target),
        tolerance: str(x.tolerance),
        levels: (x.levels as unknown[] | null)?.map(String) ?? null,
        choices: (x.choices as string[] | null) ?? null,
        expectedMin: str(x.expected_min),
        expectedMax: str(x.expected_max),
      })),
      conditions: conditions.map((c) => ({
        code: String(c.code),
        label: String(c.label),
        isControl: Boolean(c.is_control),
        targets: c.targets as Record<string, number>,
        replicates: Number(c.replicates),
      })),
      sampleGroups: groups.map((g) => ({
        name: String(g.name),
        samplesPerRun: Number(g.samples_per_run),
        container: String(g.container),
        storage: String(g.storage),
      })),
      observationTemplates: templates.map((t) => ({
        dayOffset: Number(t.day_offset),
        windowDays: Number(t.window_days),
        lateLimitDays: Number(t.late_limit_days),
        variableKeys: (t.variable_keys as string[]).slice().sort(),
        photoRequired: Boolean(t.photo_required),
        ...(t.sample_group_id
          ? { sampleGroup: String(groups.find((g) => g.id === t.sample_group_id)?.name ?? '') }
          : {}),
      })),
    });
  }
  const versionByCode = new Map(
    runs.map((r) => [String(r.code), versionNumber.get(String(r.protocol_version_id)) ?? 1]),
  );
  const codeById = new Map(runs.map((r) => [String(r.id), String(r.code)]));

  // Split sides and per-sample inclusion.
  const sampleRows = await rows(
    db
      .from('release_samples')
      .select('included, side, reason, samples ( code )')
      .eq('release_id', releaseId),
    'release samples',
  );
  const bySample = new Map(
    sampleRows.map((x) => [String((x.samples as { code: string } | null)?.code), x]),
  );

  // Instrument series and the uploaded attachments of the included runs.
  // Release contents (spec: Dataset Studio step 3): each part can be left out; the outcome
  // dataset is always included.
  const withInstruments = release.include_instruments !== false;
  const series =
    withInstruments && includedIds.length
      ? await rows(
          db
            .from('measurement_series')
            .select(
              'run_id, unit, reading_count, started_at, ended_at, min_value, max_value, mean_value, target_value, tolerance, seconds_outside_tolerance, variables ( key )',
            )
            .in('run_id', includedIds),
          'series',
        )
      : [];
  const attachments: { runCode: string; n: number; bytes: Uint8Array }[] = [];
  if (withInstruments && release.include_evidence !== false && includedIds.length) {
    const files = await rows(
      db
        .from('instrument_files')
        .select('run_id, storage_path, sha256, created_at')
        .in('run_id', includedIds)
        .eq('status', 'parsed')
        .order('created_at'),
      'instrument files',
    );
    const perRun = new Map<string, number>();
    for (const f of files) {
      const code = codeById.get(String(f.run_id)) ?? '';
      const n = (perRun.get(code) ?? 0) + 1;
      perRun.set(code, n);
      const dl = await db.storage.from('instrument-files').download(String(f.storage_path));
      if (dl.error) throw new Error(`download of instrument file failed: ${dl.error.message}`);
      attachments.push({ runCode: code, n, bytes: new Uint8Array(await dl.data.arrayBuffer()) });
    }
  }

  // Batch sheets (decision 0006): the current charges of the included runs and the recipes.
  const batch = await loadBatch(db, includedIds, codeById, usedVersionIds, versionNumber);
  // Steps as recorded (ADR 0009), on the server's clock, and logger readings at each step.
  const steps = await loadSteps(db, includedIds, codeById);
  const stepSensors = steps.length ? await loadStepSensors(db, includedIds, codeById) : [];
  // Machines and sensors scanned onto each run (ADR 0009).
  const runEquipment = await loadRunEquipment(db, includedIds, codeById);
  // Redactions required at the data rights review, applied before the input is pinned.
  const redactions = (
    await rows(
      db
        .from('release_redactions')
        .select('target, key, action, reason')
        .eq('release_id', releaseId),
      'redactions',
    )
  ).map((r) => ({
    target: r.target as Redaction['target'],
    key: String(r.key),
    action: r.action as Redaction['action'],
    reason: String(r.reason),
  }));

  const snapshot: ReleaseSnapshotV2 = {
    batch,
    ...(steps.length ? { steps } : {}),
    ...(stepSensors.length ? { stepSensors } : {}),
    ...(runEquipment.length ? { runEquipment } : {}),
    release: {
      version: String(release.version),
      kind: release.release_kind as 'synthetic_demo' | 'commercial',
      rulesVersion: String(release.rules_version),
      intendedUses: ((release.intended_uses as string[]) ?? []).slice().sort(),
      compromisedLabel: Boolean(release.compromised_label),
      evaluationScores: true,
      leftOut: [
        ...(release.include_predictions === false ? (['evaluation_set'] as const) : []),
        ...(release.include_annotations === false ? (['expert_annotations'] as const) : []),
        ...(release.include_evidence === false ? (['evidence_files'] as const) : []),
        ...(release.include_instruments === false ? (['instrument_series'] as const) : []),
      ],
    },
    program: base.program,
    protocols,
    runs: base.runs.map((r) => ({ ...r, protocolVersion: versionByCode.get(r.code) ?? 1 })),
    samples: base.samples.map((x) => {
      const s = bySample.get(x.code);
      return {
        ...x,
        side: (s?.side as 'training' | 'held_out' | null | undefined) ?? null,
        included: s ? Boolean(s.included) : true,
        reason: String(s?.reason ?? 'included'),
      };
    }),
    observations: base.observations,
    evidence: release.include_evidence === false ? [] : base.evidence,
    annotations: release.include_annotations === false ? [] : base.annotations,
    predictions: release.include_predictions === false ? [] : base.predictions,
    instrumentSeries: series.map((x) => ({
      runCode: codeById.get(String(x.run_id)) ?? '',
      variableKey: String((x.variables as { key: string } | null)?.key ?? ''),
      unit: str(x.unit),
      readingCount: Number(x.reading_count),
      startedAt: iso(x.started_at),
      endedAt: iso(x.ended_at),
      min: String(x.min_value),
      max: String(x.max_value),
      mean: String(x.mean_value),
      target: str(x.target_value),
      tolerance: str(x.tolerance),
      secondsOutsideTolerance: str(x.seconds_outside_tolerance),
    })),
    attachments,
  };
  return applyRedactions(snapshot, redactions);
}

/**
 * The machines scanned onto the included runs (ADR 0009): approved type, model, owner, calibrated.
 * Company equipment names and serial numbers stay out of the release.
 */
export async function loadRunEquipment(
  db: SupabaseClient,
  includedIds: string[],
  codeById: Map<string, string>,
): Promise<RunEquipmentV2[]> {
  if (includedIds.length === 0) return [];
  const { data, error } = await db
    .from('run_equipment')
    .select(
      'run_id, scan_method, calibrated, attached_at, equipment ( model, owner, approved_equipment ( name, model ) )',
    )
    .in('run_id', includedIds);
  if (error) throw new Error(`run equipment: ${error.message}`);
  return (
    (data ?? []) as unknown as {
      run_id: string;
      scan_method: 'camera' | 'typed';
      calibrated: boolean;
      attached_at: string;
      equipment: {
        model: string;
        owner: 'tenkara' | 'partner';
        approved_equipment: { name: string; model: string } | null;
      } | null;
    }[]
  ).map((r) => ({
    runCode: codeById.get(r.run_id) ?? '',
    equipmentType: r.equipment?.approved_equipment?.name ?? '',
    model: r.equipment?.model || r.equipment?.approved_equipment?.model || '',
    owner: r.equipment?.owner ?? 'partner',
    calibrated: r.calibrated,
    scanMethod: r.scan_method,
    attachedAt: new Date(r.attached_at).toISOString(),
  }));
}

/** Logger readings during each recorded step of the included runs (ADR 0009). */
export async function loadStepSensors(
  db: SupabaseClient,
  includedIds: string[],
  codeById: Map<string, string>,
): Promise<StepSensorV2[]> {
  const out: StepSensorV2[] = [];
  for (const id of includedIds) {
    const { data, error } = await db.rpc('step_sensor_summary', { p_run: id });
    if (error) throw new Error(`step sensors: ${error.message}`);
    for (const x of (data ?? []) as Record<string, unknown>[])
      out.push({
        runCode: codeById.get(id) ?? '',
        step: Number(x.step_number),
        variableKey: String(x.variable_key),
        unit: x.unit === null ? null : String(x.unit),
        readings: Number(x.reading_count),
        min: x.min_value === null ? null : String(x.min_value),
        max: x.max_value === null ? null : String(x.max_value),
        mean: x.mean_value === null ? null : String(x.mean_value),
        atEnd: x.value_at_end === null ? null : String(x.value_at_end),
        secondsFromEnd: x.seconds_from_end === null ? null : String(x.seconds_from_end),
      });
  }
  return out;
}

/** The steps recorded on the included runs, times moved to the server's clock (ADR 0009). */
export async function loadSteps(
  db: SupabaseClient,
  includedIds: string[],
  codeById: Map<string, string>,
): Promise<RunStepV2[]> {
  if (!includedIds.length) return [];
  const recs = await rows(
    db
      .from('run_step_records')
      .select(
        'run_id, started_at, ended_at, device_offset_ms, note, process_steps ( step_number, title, timed, planned_seconds )',
      )
      .in('run_id', includedIds),
    'step records',
  );
  const onServer = (v: unknown, offset: number) =>
    v ? new Date(Date.parse(String(v)) - offset).toISOString() : null;
  return recs.map((r) => {
    const st = r.process_steps as {
      step_number: number;
      title: string;
      timed: boolean;
      planned_seconds: number | null;
    } | null;
    const offset = Number(r.device_offset_ms ?? 0);
    return {
      runCode: codeById.get(String(r.run_id)) ?? '',
      step: Number(st?.step_number ?? 0),
      title: String(st?.title ?? ''),
      timed: Boolean(st?.timed),
      plannedSeconds: st?.planned_seconds ?? null,
      startedAt: onServer(r.started_at, offset),
      endedAt: onServer(r.ended_at, offset),
      deviceOffsetMs: offset,
      note: String(r.note ?? ''),
    };
  });
}

export async function loadBatch(
  db: SupabaseClient,
  includedIds: string[],
  codeById: Map<string, string>,
  versionIds: string[],
  versionNumber: Map<string, number>,
): Promise<NonNullable<ReleaseSnapshotV2['batch']>> {
  if (!includedIds.length) return { recipes: [], charges: [] };
  const charges = await rows(
    db
      .from('batch_charges')
      .select(
        'run_id, unit, formula_quantity, quantity, outside_tolerance, note, lot_number, correction_reason, material_receipt_id, formula_ingredients ( key ), material_receipts ( source, received_on )',
      )
      .in('run_id', includedIds)
      .is('superseded_by', null),
    'batch charges',
  );
  if (!charges.length) return { recipes: [], charges: [] };
  const receiptIds = [
    ...new Set(
      charges
        .map((c) => c.material_receipt_id)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const coa = new Set(
    receiptIds.length
      ? (
          await rows(
            db
              .from('material_receipt_files')
              .select('receipt_id')
              .in('receipt_id', receiptIds)
              .eq('kind', 'coa')
              .not('received_at', 'is', null),
            'certificates',
          )
        ).map((f) => String(f.receipt_id))
      : [],
  );
  const recipes = [];
  for (const vid of versionIds) {
    const [ingredients, steps, conditions] = await Promise.all([
      rows(
        db.from('formula_ingredients').select('*').eq('protocol_version_id', vid),
        'ingredients',
      ),
      rows(
        db
          .from('process_steps')
          .select(
            'step_number, instruction, title, timed, planned_seconds, variable_keys, approved_equipment ( name, model )',
          )
          .eq('protocol_version_id', vid),
        'steps',
      ),
      rows(
        db.from('design_conditions').select('code, formula').eq('protocol_version_id', vid),
        'conditions',
      ),
    ]);
    recipes.push({
      version: versionNumber.get(vid) ?? 1,
      ingredients: ingredients.map((i) => ({
        key: String(i.key),
        name: String(i.name),
        unit: String(i.unit),
        quantity: String(i.quantity),
        tolerancePct: str(i.tolerance_pct),
        specification: String(i.specification),
        byCondition: Object.fromEntries(
          conditions
            .filter((c) => (c.formula as Record<string, unknown>)?.[String(i.key)] !== undefined)
            .map((c): [string, string] => [
              String(c.code),
              String((c.formula as Record<string, unknown>)[String(i.key)]),
            ])
            .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
        ),
      })),
      steps: steps.map((x) => {
        const e = x.approved_equipment as { name: string; model: string } | null;
        const keys = (x.variable_keys as string[] | null) ?? [];
        const plain = !x.title && !x.timed && x.planned_seconds === null && keys.length === 0;
        return {
          n: Number(x.step_number),
          instruction: String(x.instruction),
          equipment: e ? [e.name, e.model].filter(Boolean).join(' ') : null,
          // Timing and fields only where a step has them, so earlier inputs stay byte-identical.
          ...(plain
            ? {}
            : {
                title: String(x.title ?? ''),
                timed: Boolean(x.timed),
                plannedSeconds: x.planned_seconds === null ? null : Number(x.planned_seconds),
                fields: [...keys].sort(),
              }),
        };
      }),
    });
  }
  return {
    recipes,
    charges: charges.map((c) => {
      const receipt = c.material_receipts as { source: string; received_on: string } | null;
      return {
        runCode: codeById.get(String(c.run_id)) ?? '',
        ingredientKey: String((c.formula_ingredients as { key: string } | null)?.key ?? ''),
        unit: String(c.unit),
        formulaQuantity: String(c.formula_quantity),
        quantity: String(c.quantity),
        outsideTolerance: Boolean(c.outside_tolerance),
        note: String(c.note ?? ''),
        lot: String(c.lot_number),
        lotSource: receipt ? (receipt.source === 'tenkara' ? 'tenkara' : 'supplier') : 'typed',
        receivedOn: receipt ? String(receipt.received_on) : null,
        certificateOfAnalysis: c.material_receipt_id
          ? coa.has(String(c.material_receipt_id))
          : false,
        corrected: c.correction_reason !== null,
      };
    }),
  };
}

const contentType = (path: string) =>
  path.endsWith('.json')
    ? 'application/json'
    : path.endsWith('.csv')
      ? 'text/csv'
      : path.endsWith('.md')
        ? 'text/markdown'
        : 'image/jpeg';

export async function uploadBuilt(
  db: SupabaseClient,
  id: string,
  built: BuiltRelease,
): Promise<void> {
  for (const f of built.files) {
    const up = await db.storage
      .from('releases')
      .upload(`${id}/${f.path}`, f.bytes, { upsert: true, contentType: contentType(f.path) });
    if (up.error) throw new Error(`upload ${f.path} failed: ${up.error.message}`);
  }
}

/** Build a v2 release: files, checks and the pinned input. */
export async function buildV2(db: SupabaseClient, id: string): Promise<void> {
  const snapshot = await loadSnapshotV2(db, id);
  const built = await buildReleaseV2(snapshot);
  const ids = await db.rpc('release_identifiers', { p_release: id });
  if (ids.error) throw new Error(`release_identifiers failed: ${ids.error.message}`);
  const checks = checkRelease(snapshot, built, (ids.data ?? []) as string[]);
  // A rebuild after a redaction must not leave earlier files behind: remove those the new build
  // no longer has (e.g. instrument attachments), then upload the new ones.
  const [previous] = await rows(
    db.from('dataset_releases').select('manifest').eq('id', id),
    'release',
  );
  const before = (
    ((previous?.manifest as { files?: { path: string }[] } | null)?.files ?? []) as {
      path: string;
    }[]
  ).map((f) => f.path);
  const now = new Set(built.files.map((f) => f.path));
  const stale = before.filter((p) => !now.has(p)).map((p) => `${id}/${p}`);
  if (stale.length) {
    const rm = await db.storage.from('releases').remove(stale);
    if (rm.error) throw new Error(`removing earlier files failed: ${rm.error.message}`);
  }
  await uploadBuilt(db, id, built);
  const source = encodeSnapshot(snapshot);
  const sourcePath = `sources/${id}.json`;
  const up = await db.storage
    .from('releases')
    .upload(sourcePath, source, { upsert: true, contentType: 'application/json' });
  if (up.error) throw new Error(`upload of build input failed: ${up.error.message}`);
  const rec = await db.rpc('record_release_build_v2', {
    p_release: id,
    p_manifest: built.manifest,
    p_manifest_sha256: built.manifestSha256,
    p_storage_prefix: id,
    p_checks: checks,
    p_source_path: sourcePath,
    p_source_sha256: createHash('sha256').update(source).digest('hex'),
  });
  if (rec.error) throw new Error(`record_release_build_v2 failed: ${rec.error.message}`);
}

/** The generators this worker can run, by the version a release pinned. */
export const GENERATORS: Record<string, (s: never) => Promise<BuiltRelease>> = {
  [RELEASE_GENERATOR_VERSION]: buildRelease as (s: never) => Promise<BuiltRelease>,
  [RELEASE_GENERATOR_V2]: buildReleaseV2 as (s: never) => Promise<BuiltRelease>,
};

/** release.rebuild: rebuild from the pinned input with the pinned generator and record the result. */
export function releaseRebuildHandler(db: SupabaseClient): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.release_id ?? '');
    const [release] = await rows(
      db
        .from('dataset_releases')
        .select('generator_version, source_path, source_sha256')
        .eq('id', id),
      'release',
    );
    if (!release?.source_path) throw new Error(`release ${id} has no pinned build input`);
    const generate = GENERATORS[String(release.generator_version)];
    if (!generate)
      throw new Error(
        `generator ${String(release.generator_version)} is not available in this worker`,
      );
    const dl = await db.storage.from('releases').download(String(release.source_path));
    if (dl.error) throw new Error(`download of build input failed: ${dl.error.message}`);
    const bytes = new Uint8Array(await dl.data.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== String(release.source_sha256))
      throw new Error('the pinned build input does not match its checksum');
    const built = await generate(decodeSnapshot(bytes) as never);
    const rec = await db.rpc('record_release_rebuild', {
      p_release: id,
      p_manifest_sha256: built.manifestSha256,
    });
    if (rec.error) throw new Error(`record_release_rebuild failed: ${rec.error.message}`);
  };
}
