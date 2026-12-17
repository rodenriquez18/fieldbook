import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildRelease,
  RELEASE_GENERATOR_V2,
  RELEASE_GENERATOR_VERSION,
  type Cell,
  type ReleaseSnapshot,
} from '@fieldbook/domain';
import type { JobHandler } from '../runner.js';
import { buildV2, decodeSnapshot, GENERATORS } from './release-v2.js';

/**
 * release.build (spec: Dataset Studio, steps 5-6). Loads the release's pinned runs and their data,
 * builds the files with the deterministic builder in @fieldbook/domain, uploads them under
 * releases/{release id}/ and records the manifest. Rebuilding the same release gives the same
 * files and checksums (QA-036, QA-056). Evidence goes in as the metadata-scrubbed copy only.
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
const cell = (m: Row): Cell =>
  m.value_number !== null && m.value_number !== undefined
    ? String(m.value_number)
    : m.value_boolean !== null && m.value_boolean !== undefined
      ? Boolean(m.value_boolean)
      : (str(m.value_text) ?? null);
const iso = (v: unknown): string | null => (v ? new Date(String(v)).toISOString() : null);

export async function loadSnapshot(
  db: SupabaseClient,
  releaseId: string,
): Promise<ReleaseSnapshot> {
  const [release] = await rows(
    db.from('dataset_releases').select('*').eq('id', releaseId),
    'release',
  );
  if (!release) throw new Error(`release ${releaseId} not found`);
  const programId = String(release.program_id);
  const codes = (release.manufacturer_codes ?? {}) as Record<string, string>;
  const [program] = await rows(
    db.from('programs').select('code, name, program_type').eq('id', programId),
    'program',
  );
  const items = await rows(
    db.from('release_items').select('*').eq('release_id', releaseId),
    'release items',
  );
  const runs = await rows(
    db
      .from('runs')
      .select(
        'id, code, protocol_version_id, design_condition_id, assignment_id, produced_at, expert_status',
      )
      .eq('program_id', programId),
    'runs',
  );
  const includedRunIds = items.filter((i) => i.included).map((i) => String(i.run_id));
  // One protocol version per release in M3: the version of the included runs (or the first run).
  const protocolId = String(
    runs.find((r) => includedRunIds.includes(String(r.id)))?.protocol_version_id ??
      runs[0]?.protocol_version_id,
  );
  const [protocol] = await rows(
    db.from('protocol_versions').select('*').eq('id', protocolId),
    'protocol',
  );
  if (!program || !protocol) throw new Error('program or protocol missing');
  const [variables, conditions, groups, templates, assignments] = await Promise.all([
    rows(db.from('variables').select('*').eq('protocol_version_id', protocolId), 'variables'),
    rows(
      db.from('design_conditions').select('*').eq('protocol_version_id', protocolId),
      'conditions',
    ),
    rows(
      db.from('sample_groups').select('*').eq('protocol_version_id', protocolId),
      'sample groups',
    ),
    rows(
      db.from('observation_templates').select('*').eq('protocol_version_id', protocolId),
      'templates',
    ),
    rows(
      db.from('assignments').select('id, organization_id').eq('program_id', programId),
      'assignments',
    ),
  ]);
  const varById = new Map(variables.map((v) => [String(v.id), v]));
  const condById = new Map(conditions.map((c) => [String(c.id), c]));
  const orgByAssignment = new Map(
    assignments.map((a) => [String(a.id), String(a.organization_id)]),
  );
  const templateById = new Map(templates.map((t) => [String(t.id), t]));
  const runIds = runs.map((r) => String(r.id));
  const runCode = new Map(runs.map((r) => [String(r.id), String(r.code)]));

  const [
    measurements,
    samples,
    observations,
    evidence,
    annotations,
    predictions,
    flags,
    stepRecords,
  ] = await Promise.all([
    // Current values only: a corrected value is replaced by its latest revision.
    rows(
      db.from('measurements').select('*').in('run_id', includedRunIds).is('superseded_by', null),
      'measurements',
    ),
    rows(
      db
        .from('samples')
        .select('id, code, run_id, sample_group_id, storage_condition, status')
        .in('run_id', includedRunIds),
      'samples',
    ),
    rows(
      db
        .from('observations')
        .select('*')
        .in('run_id', includedRunIds)
        .not('submitted_at', 'is', null),
      'observations',
    ),
    rows(
      db
        .from('evidence')
        .select('id, run_id, sample_id, observation_id, kind, sha256, status')
        .in('run_id', includedRunIds)
        .eq('status', 'received'),
      'evidence',
    ),
    rows(db.from('expert_annotations').select('*').in('run_id', includedRunIds), 'annotations'),
    rows(
      db
        .from('model_predictions')
        .select('*')
        .eq('program_id', programId)
        .not('locked_at', 'is', null),
      'predictions',
    ),
    rows(db.from('flags').select('run_id').in('run_id', runIds), 'flags'),
    // Steps recorded on the runs (ADR 0009), to name the step each value was recorded at.
    rows(
      db
        .from('run_step_records')
        .select('id, process_steps ( step_number )')
        .in('run_id', includedRunIds),
      'step records',
    ),
  ]);
  const groupById = new Map(groups.map((g) => [String(g.id), String(g.name)]));
  const sampleById = new Map(samples.map((s) => [String(s.id), s]));
  const obsById = new Map(observations.map((o) => [String(o.id), o]));
  const evidenceById = new Map(evidence.map((e) => [String(e.id), e]));

  // Scrubbed copies of every included photo and video; the build waits until the worker has made them all.
  const scrubbed = evidence.length
    ? await rows(
        db
          .from('evidence_derivatives')
          .select('evidence_id, storage_path')
          .eq('kind', 'scrubbed')
          .in(
            'evidence_id',
            evidence.map((e) => String(e.id)),
          ),
        'derivatives',
      )
    : [];
  const evidenceFiles = [];
  for (const e of evidence.filter((x) => x.kind === 'photo' || x.kind === 'video')) {
    const d = scrubbed.find((x) => String(x.evidence_id) === String(e.id));
    if (!d) throw new Error(`evidence ${String(e.id)} has no scrubbed copy yet; retrying later`);
    const dl = await db.storage.from('evidence-derivatives').download(String(d.storage_path));
    if (dl.error) throw new Error(`download of scrubbed copy failed: ${dl.error.message}`);
    const obs = e.observation_id ? obsById.get(String(e.observation_id)) : undefined;
    evidenceFiles.push({
      id: String(e.id),
      sampleCode: String(sampleById.get(String(e.sample_id))?.code ?? 'no-sample'),
      runCode: String(runCode.get(String(e.run_id))),
      dayOffset: obs && obs.kind === 'scheduled' ? Number(obs.day_offset) : null,
      kind: String(e.kind),
      originalSha256: String(e.sha256),
      // Photos ship as the scrubbed JPEG, videos as the scrubbed .webm or .mp4 (video.ts).
      extension: String(d.storage_path).split('.').pop() ?? 'bin',
      bytes: new Uint8Array(await dl.data.arrayBuffer()),
    });
  }

  const flagCount = (id: string) => flags.filter((f) => String(f.run_id) === id).length;
  const stepNumber = new Map(
    stepRecords.map((x) => [
      String(x.id),
      Number((x.process_steps as { step_number: number } | null)?.step_number ?? 0),
    ]),
  );
  const itemByRun = new Map(items.map((i) => [String(i.run_id), i]));

  return {
    release: {
      version: String(release.version),
      kind: release.release_kind as 'synthetic_demo' | 'commercial',
      rulesVersion: String(release.rules_version),
    },
    program: {
      code: String(program.code),
      name: String(program.name),
      type: String(program.program_type),
    },
    protocol: {
      version: Number(protocol.version),
      acceptanceCriteria: String(protocol.acceptance_criteria),
      safetyStop: String(protocol.safety_stop),
      photoProtocol: String(protocol.photo_protocol),
      variables: variables.map((v) => ({
        key: String(v.key),
        name: String(v.name),
        role: String(v.role),
        dataType: String(v.data_type),
        unit: str(v.unit),
        stage: String(v.stage),
        method: String(v.method),
        target: str(v.target),
        tolerance: str(v.tolerance),
        levels: (v.levels as unknown[] | null)?.map(String) ?? null,
        choices: (v.choices as string[] | null) ?? null,
        expectedMin: str(v.expected_min),
        expectedMax: str(v.expected_max),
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
      })),
    },
    runs: runs.map((r) => {
      const id = String(r.id);
      const item = itemByRun.get(id);
      const org = r.assignment_id ? orgByAssignment.get(String(r.assignment_id)) : undefined;
      return {
        code: String(r.code),
        conditionCode: String(condById.get(String(r.design_condition_id))?.code ?? ''),
        manufacturerCode: org ? (codes[org] ?? null) : null,
        included: Boolean(item?.included),
        reason: String(item?.reason ?? 'not in release'),
        sourceRevision: Number(item?.source_revision ?? 0),
        qualityStatus: String(item?.quality_status ?? 'draft'),
        outcome: str(item?.outcome),
        expertStatus: String(r.expert_status),
        producedAt: iso(r.produced_at),
        measurements: measurements
          .filter((m) => String(m.run_id) === id && m.observation_id === null)
          .map((m) => ({
            variableKey: String(varById.get(String(m.variable_id))?.key),
            target: str(m.target_value),
            value: cell(m),
            unit: str(m.unit),
            note: String(m.note ?? ''),
            outsideTolerance: Boolean(m.outside_tolerance),
            outOfExpectedRange: Boolean(m.out_of_expected_range),
            // Only for values recorded at a step, so earlier inputs stay byte-identical (QA-036).
            ...(m.step_record_id && stepNumber.has(String(m.step_record_id))
              ? {
                  step: stepNumber.get(String(m.step_record_id)) ?? 0,
                  recordedAt: iso(m.recorded_at) ?? '',
                }
              : {}),
          })),
        flagCount: flagCount(id),
      };
    }),
    samples: samples.map((s) => ({
      code: String(s.code),
      runCode: String(runCode.get(String(s.run_id))),
      group: String(groupById.get(String(s.sample_group_id)) ?? ''),
      storageCondition: String(s.storage_condition),
      status: String(s.status),
    })),
    observations: observations.map((o) => ({
      sampleCode: String(sampleById.get(String(o.sample_id))?.code),
      runCode: String(runCode.get(String(o.run_id))),
      kind: o.kind as 'scheduled' | 'unscheduled',
      dayOffset:
        o.kind === 'scheduled'
          ? Number(templateById.get(String(o.template_id))?.day_offset ?? o.day_offset)
          : null,
      actualDayOffset: str(o.actual_day_offset),
      late: Boolean(o.late),
      submittedAt: iso(o.submitted_at) ?? '',
      status: String(o.status),
      values: measurements
        .filter((m) => String(m.observation_id) === String(o.id))
        .map((m) => ({
          variableKey: String(varById.get(String(m.variable_id))?.key),
          value: cell(m),
          unit: str(m.unit),
          note: String(m.note ?? ''),
          outOfExpectedRange: Boolean(m.out_of_expected_range),
        })),
    })),
    evidence: evidenceFiles,
    annotations: annotations.map((a) => ({
      runCode: String(runCode.get(String(a.run_id))),
      level: String(a.level),
      statement: String(a.statement),
      confidence: String(a.confidence),
      evidenceIds: ((a.evidence_ids as string[]) ?? []).filter((id) => evidenceById.has(id)),
      alternatives: String(a.alternatives ?? ''),
      limitations: String(a.limitations ?? ''),
    })),
    predictions: predictions.map((p) => ({
      provider: String(p.provider),
      modelId: String(p.model_id),
      predictedAt: iso(p.predicted_at) ?? '',
      prompt: String(p.prompt),
      systemInstructions: String(p.system_instructions),
      config: p.config,
      response: String(p.response),
      predictions: p.predictions,
      confidence: str(p.confidence),
      rubricVersion: String(p.rubric_version),
      lockedAt: iso(p.locked_at),
      sha256: str(p.sha256),
    })),
  };
}

export function releaseHandler(db: SupabaseClient): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.release_id ?? '');
    const [release] = await rows(
      db.from('dataset_releases').select('generator_version, status').eq('id', id),
      'release',
    );
    if (!release) throw new Error(`release ${id} not found`);
    if (release.generator_version === RELEASE_GENERATOR_V2) {
      await buildV2(db, id);
      return;
    }
    // A newer generator always makes a new release version (QA-055): never rebuild with another.
    if (release.generator_version !== RELEASE_GENERATOR_VERSION) {
      throw new Error(
        `release needs generator ${String(release.generator_version)}, this worker has ${RELEASE_GENERATOR_VERSION}`,
      );
    }
    const built = await buildRelease(await loadSnapshot(db, id));
    for (const f of built.files) {
      const up = await db.storage.from('releases').upload(`${id}/${f.path}`, f.bytes, {
        upsert: true,
        contentType: f.path.endsWith('.json')
          ? 'application/json'
          : f.path.endsWith('.csv')
            ? 'text/csv'
            : f.path.endsWith('.md')
              ? 'text/markdown'
              : 'image/jpeg',
      });
      if (up.error) throw new Error(`upload ${f.path} failed: ${up.error.message}`);
    }
    const rec = await db.rpc('record_release_build', {
      p_release: id,
      p_manifest: built.manifest,
      p_manifest_sha256: built.manifestSha256,
      p_storage_prefix: id,
    });
    if (rec.error) throw new Error(`record_release_build failed: ${rec.error.message}`);
  };
}

/**
 * Rebuild a release and return the manifest checksum (QA-036, QA-056): from the pinned build input
 * with the pinned generator when the release has one (v2), else from the pinned runs (v1).
 */
export async function rebuildManifestSha256(
  db: SupabaseClient,
  releaseId: string,
): Promise<string> {
  const [release] = await rows(
    db.from('dataset_releases').select('generator_version, source_path').eq('id', releaseId),
    'release',
  );
  const generate = GENERATORS[String(release?.generator_version)];
  if (release?.source_path && generate) {
    const dl = await db.storage.from('releases').download(String(release.source_path));
    if (dl.error) throw new Error(`download of build input failed: ${dl.error.message}`);
    return (await generate(decodeSnapshot(new Uint8Array(await dl.data.arrayBuffer())) as never))
      .manifestSha256;
  }
  return (await buildRelease(await loadSnapshot(db, releaseId))).manifestSha256;
}
