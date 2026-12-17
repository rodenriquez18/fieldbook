/**
 * Dataset release builder (spec: Dataset Studio). Pure and deterministic: the same snapshot always
 * gives byte-identical files and checksums (QA-036, QA-056). Pinned here:
 * - file order and row order (stable sort keys);
 * - CSV dialect: comma, double-quote quoting only when needed, LF line endings, UTF-8, header row;
 * - JSON: keys sorted, 2-space indent, LF, trailing newline;
 * - numbers exactly as stored (strings from the database, never re-rounded);
 * - timestamps ISO 8601 in UTC;
 * - no build time or other run-specific value inside any file (the build time is stored only on
 *   the release record).
 * Manufacturers appear only as stable codes; operator names, emails, devices and locations never
 * appear (spec: anonymise).
 */

export const RELEASE_GENERATOR_VERSION = 'fieldbook-release/1';

export type Cell = string | number | boolean | null;

export interface ReleaseVariable {
  readonly key: string;
  readonly name: string;
  readonly role: string;
  readonly dataType: string;
  readonly unit: string | null;
  readonly stage: string;
  readonly method: string;
  readonly target: string | null;
  readonly tolerance: string | null;
  readonly levels: readonly string[] | null;
  readonly choices: readonly string[] | null;
  readonly expectedMin: string | null;
  readonly expectedMax: string | null;
}

export interface ReleaseSnapshot {
  readonly release: {
    readonly version: string;
    readonly kind: 'synthetic_demo' | 'commercial';
    readonly rulesVersion: string;
  };
  readonly program: { readonly code: string; readonly name: string; readonly type: string };
  readonly protocol: {
    readonly version: number;
    readonly acceptanceCriteria: string;
    readonly safetyStop: string;
    readonly photoProtocol: string;
    readonly variables: readonly ReleaseVariable[];
    readonly conditions: readonly {
      readonly code: string;
      readonly label: string;
      readonly isControl: boolean;
      readonly targets: Readonly<Record<string, string | number>>;
      readonly replicates: number;
    }[];
    readonly sampleGroups: readonly {
      readonly name: string;
      readonly samplesPerRun: number;
      readonly container: string;
      readonly storage: string;
    }[];
    readonly observationTemplates: readonly {
      readonly dayOffset: number;
      readonly windowDays: number;
      readonly lateLimitDays: number;
      readonly variableKeys: readonly string[];
      readonly photoRequired: boolean;
      /** The sample kind a check-in is for (ADR 0009); absent when it is for every kind. */
      readonly sampleGroup?: string;
    }[];
  };
  /** Every run of the program, included or not, with the reason (spec: release items). */
  readonly runs: readonly {
    readonly code: string;
    readonly conditionCode: string;
    readonly manufacturerCode: string | null;
    readonly included: boolean;
    readonly reason: string;
    readonly sourceRevision: number;
    readonly qualityStatus: string;
    readonly outcome: string | null;
    readonly expertStatus: string;
    readonly producedAt: string | null;
    /** Production and setup measurements: target vs actual. */
    readonly measurements: readonly {
      readonly variableKey: string;
      readonly target: string | null;
      readonly value: Cell;
      readonly unit: string | null;
      readonly note: string;
      readonly outsideTolerance: boolean;
      readonly outOfExpectedRange: boolean;
      /** The step it was recorded at and when, on the server's clock (ADR 0009); absent otherwise. */
      readonly step?: number;
      readonly recordedAt?: string;
    }[];
    readonly flagCount: number;
  }[];
  readonly samples: readonly {
    readonly code: string;
    readonly runCode: string;
    readonly group: string;
    readonly storageCondition: string;
    readonly status: string;
  }[];
  readonly observations: readonly {
    readonly sampleCode: string;
    readonly runCode: string;
    readonly kind: 'scheduled' | 'unscheduled';
    readonly dayOffset: number | null;
    readonly actualDayOffset: string | null;
    readonly late: boolean;
    readonly submittedAt: string;
    readonly status: string;
    readonly values: readonly {
      readonly variableKey: string;
      readonly value: Cell;
      readonly unit: string | null;
      readonly note: string;
      readonly outOfExpectedRange: boolean;
    }[];
  }[];
  readonly evidence: readonly {
    /** Internal id: only used to tie annotations to files; never written into the release. */
    readonly id: string;
    readonly sampleCode: string;
    readonly runCode: string;
    readonly dayOffset: number | null;
    readonly kind: string;
    readonly originalSha256: string;
    readonly extension: string;
    /** The metadata-scrubbed copy (never the original, which may carry device metadata). */
    readonly bytes: Uint8Array;
  }[];
  readonly annotations: readonly {
    readonly runCode: string;
    readonly level: string;
    readonly statement: string;
    readonly confidence: string;
    readonly evidenceIds: readonly string[];
    readonly alternatives: string;
    readonly limitations: string;
  }[];
  readonly predictions: readonly {
    readonly provider: string;
    readonly modelId: string;
    readonly predictedAt: string;
    readonly prompt: string;
    readonly systemInstructions: string;
    readonly config: unknown;
    readonly response: string;
    readonly predictions: unknown;
    readonly confidence: string | null;
    readonly rubricVersion: string;
    readonly lockedAt: string | null;
    readonly sha256: string | null;
  }[];
}

export interface ReleaseFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export interface ManifestEntry {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface BuiltRelease {
  /** Data files, sorted by path, plus manifest.json last. */
  readonly files: readonly ReleaseFile[];
  readonly manifest: {
    readonly generator_version: string;
    readonly rules_version: string;
    readonly release_version: string;
    readonly release_kind: string;
    readonly program: string;
    readonly files: readonly ManifestEntry[];
  };
  readonly manifestSha256: string;
}

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------
const encoder = new TextEncoder();

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export function stableJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

function csvCell(value: Cell): string {
  if (value === null) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function byKeys<T>(...keys: ((x: T) => string | number)[]) {
  return (a: T, b: T): number => {
    for (const k of keys) {
      const x = k(a);
      const y = k(b);
      if (x < y) return -1;
      if (x > y) return 1;
    }
    return 0;
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
export async function buildRelease(s: ReleaseSnapshot): Promise<BuiltRelease> {
  const synthetic = s.release.kind === 'synthetic_demo';
  const banner = synthetic
    ? 'SYNTHETIC DEMO DATA. Not real experimental results. Never for sale, training or evaluation.'
    : '';
  const included = new Set(s.runs.filter((r) => r.included).map((r) => r.code));
  const runs = [...s.runs].sort(byKeys((r) => r.code));
  const samples = s.samples.filter((x) => included.has(x.runCode)).sort(byKeys((x) => x.code));
  const observations = s.observations
    .filter((o) => included.has(o.runCode))
    .sort(
      byKeys(
        (o) => o.sampleCode,
        (o) => (o.kind === 'scheduled' ? 0 : 1),
        (o) => o.dayOffset ?? -1,
        (o) => o.submittedAt,
      ),
    );
  const evidence = s.evidence
    .filter((e) => included.has(e.runCode))
    .sort(
      byKeys(
        (e) => e.sampleCode,
        (e) => e.dayOffset ?? -1,
        (e) => e.originalSha256,
        (e) => e.id,
      ),
    );
  const variables = [...s.protocol.variables].sort(byKeys((v) => v.key));
  const productionKeys = variables.filter(
    (v) => v.stage !== 'observation' && v.dataType !== 'photo',
  );
  const observationKeys = variables.filter(
    (v) => v.stage === 'observation' && v.dataType !== 'photo',
  );

  // Evidence files are named by sample, day and position, never by original file name.
  const evidenceNames = new Map<string, string>();
  const perSlot = new Map<string, number>();
  for (const e of evidence) {
    const slot = `${e.sampleCode}-${e.dayOffset === null ? 'unscheduled' : `day${String(e.dayOffset).padStart(2, '0')}`}`;
    const n = (perSlot.get(slot) ?? 0) + 1;
    perSlot.set(slot, n);
    evidenceNames.set(e.id, `evidence/${slot}-${n}.${e.extension}`);
  }

  const files: ReleaseFile[] = [];
  const text = (path: string, body: string) => files.push({ path, bytes: encoder.encode(body) });

  text(
    'README.md',
    [
      `# Program ${s.program.code}: ${s.program.name}`,
      '',
      ...(synthetic ? [`**${banner}**`, ''] : []),
      `Release ${s.release.version} (${s.release.kind}). Protocol version ${s.protocol.version}.`,
      `Generator ${RELEASE_GENERATOR_VERSION}; anonymisation rules ${s.release.rulesVersion}.`,
      '',
      '## Files',
      '',
      '- `protocol.json`: the protocol version every run followed',
      '- `experiments.csv`: one row per run, with outcome and data quality, and target vs actual',
      '- `samples.csv`: every sample of an included run',
      '- `observations.csv`: every observation value, scheduled and unscheduled',
      '- `evidence/`: metadata-scrubbed copies of the photos, named by sample and day',
      '- `expert_annotations.csv`: graded expert annotations (level is exported)',
      '- `model_predictions.json`: locked model predictions and the verified outcomes per condition',
      '- `data_dictionary.md`: every field with definition, unit, method and allowed values',
      '- `quality_report.md`: included and excluded runs with reasons, and flags',
      '- `manifest.json`: every file with its size and SHA-256',
      '',
      'Outcome and data quality are independent: a Failed run with verified data is included.',
      'Timestamps are ISO 8601 in UTC. Manufacturers appear only as codes.',
      '',
    ].join('\n'),
  );

  text(
    'protocol.json',
    stableJson({
      synthetic,
      program: s.program,
      protocol_version: s.protocol.version,
      acceptance_criteria: s.protocol.acceptanceCriteria,
      safety_stop: s.protocol.safetyStop,
      photo_protocol: s.protocol.photoProtocol,
      variables,
      design_conditions: [...s.protocol.conditions].sort(byKeys((c) => c.code)),
      sample_groups: [...s.protocol.sampleGroups].sort(byKeys((g) => g.name)),
      observation_schedule: [...s.protocol.observationTemplates].sort(byKeys((t) => t.dayOffset)),
    }),
  );

  const included_runs = runs.filter((r) => r.included);
  text(
    'experiments.csv',
    toCsv(
      [
        'run',
        'condition',
        'manufacturer',
        'produced_at',
        'outcome',
        'data_quality',
        'expert_status',
        'source_revision',
        ...productionKeys.flatMap((v) => [
          `${v.key}_target`,
          `${v.key}_actual`,
          `${v.key}_unit`,
          `${v.key}_note`,
        ]),
        'synthetic',
      ],
      included_runs.map((r) => [
        r.code,
        r.conditionCode,
        r.manufacturerCode,
        r.producedAt,
        r.outcome,
        r.qualityStatus,
        r.expertStatus,
        r.sourceRevision,
        ...productionKeys.flatMap((v) => {
          const m = r.measurements.find((x) => x.variableKey === v.key);
          return [m?.target ?? null, m?.value ?? null, m?.unit ?? v.unit, m?.note ?? ''];
        }),
        synthetic,
      ]),
    ),
  );

  text(
    'samples.csv',
    toCsv(
      ['sample', 'run', 'sample_group', 'storage_condition', 'status', 'synthetic'],
      samples.map((x) => [x.code, x.runCode, x.group, x.storageCondition, x.status, synthetic]),
    ),
  );

  text(
    'observations.csv',
    toCsv(
      [
        'sample',
        'run',
        'kind',
        'scheduled_day',
        'actual_day_offset',
        'late',
        'submitted_at',
        'status',
        'variable',
        'value',
        'unit',
        'out_of_expected_range',
        'note',
        'synthetic',
      ],
      observations.flatMap((o) =>
        [...o.values]
          .sort(
            byKeys(
              (v) => observationKeys.findIndex((k) => k.key === v.variableKey),
              (v) => v.variableKey,
            ),
          )
          .map((v) => [
            o.sampleCode,
            o.runCode,
            o.kind,
            o.dayOffset,
            o.actualDayOffset,
            o.late,
            o.submittedAt,
            o.status,
            v.variableKey,
            v.value,
            v.unit,
            v.outOfExpectedRange,
            v.note,
            synthetic,
          ]),
      ),
    ),
  );

  for (const e of evidence) {
    files.push({ path: evidenceNames.get(e.id) ?? '', bytes: e.bytes });
  }

  text(
    'expert_annotations.csv',
    toCsv(
      [
        'run',
        'level',
        'statement',
        'confidence',
        'evidence',
        'alternatives',
        'limitations',
        'synthetic',
      ],
      s.annotations
        .filter((a) => included.has(a.runCode))
        .sort(
          byKeys(
            (a) => a.runCode,
            (a) => a.level,
            (a) => a.statement,
          ),
        )
        .map((a) => [
          a.runCode,
          a.level,
          a.statement,
          a.confidence,
          a.evidenceIds
            .map((id) => evidenceNames.get(id))
            .filter((x): x is string => Boolean(x))
            .sort()
            .join(' '),
          a.alternatives,
          a.limitations,
          synthetic,
        ]),
    ),
  );

  const outcomesByCondition: Record<string, string[]> = {};
  for (const r of included_runs) {
    (outcomesByCondition[r.conditionCode] ??= []).push(
      `${r.code}: ${r.outcome ?? 'not confirmed'}`,
    );
  }
  text(
    'model_predictions.json',
    stableJson({
      synthetic,
      predictions: [...s.predictions].sort(
        byKeys(
          (p) => p.predictedAt,
          (p) => p.sha256 ?? '',
        ),
      ),
      verified_outcomes_by_condition: outcomesByCondition,
    }),
  );

  text(
    'data_dictionary.md',
    [
      '# Data dictionary',
      '',
      ...(synthetic ? [`**${banner}**`, ''] : []),
      '| Field | Role | Type | Unit | Recorded at | Method | Allowed / expected values |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...variables.map((v) => {
        const allowed = v.choices?.length
          ? v.choices.join('; ')
          : v.levels?.length
            ? `levels ${v.levels.join(', ')}`
            : v.expectedMin !== null || v.expectedMax !== null
              ? `expected ${v.expectedMin ?? '…'} to ${v.expectedMax ?? '…'}`
              : '';
        return `| ${v.key} (${v.name}) | ${v.role} | ${v.dataType} | ${v.unit ?? ''} | ${v.stage} | ${v.method} | ${allowed} |`;
      }),
      '',
      '## Common columns',
      '',
      '- `outcome`: what happened to the product (successful, partially_successful, failed, aborted_for_safety, inconclusive)',
      '- `data_quality`: whether the record can be trusted (verified, incomplete...). Independent of the outcome.',
      '- `*_target` / `*_actual`: the design target and the value actually achieved; a deviation has a note.',
      '- `late`: submitted after the observation window, within the late limit.',
      '- `kind`: scheduled observations follow the schedule; unscheduled ones keep their real day offset.',
      '- `level` (annotations): observed_fact, interpretation, hypothesis or supported_causal_conclusion.',
      '- `synthetic`: true for synthetic demo data.',
      '',
    ].join('\n'),
  );

  text(
    'quality_report.md',
    [
      '# Quality report',
      '',
      ...(synthetic ? [`**${banner}**`, ''] : []),
      `Runs in the program: ${runs.length}. Included: ${included_runs.length}.`,
      '',
      '| Run | Included | Reason | Data quality | Outcome | Flags |',
      '| --- | --- | --- | --- | --- | --- |',
      ...runs.map(
        (r) =>
          `| ${r.code} | ${r.included ? 'yes' : 'no'} | ${r.reason} | ${r.qualityStatus} | ${r.outcome ?? ''} | ${r.flagCount} |`,
      ),
      '',
      'Invalid runs are never included; they are listed here with the reason.',
      '',
    ].join('\n'),
  );

  files.sort(byKeys((f) => f.path));
  const entries: ManifestEntry[] = [];
  for (const f of files) {
    entries.push({ path: f.path, bytes: f.bytes.byteLength, sha256: await sha256Hex(f.bytes) });
  }
  const manifest = {
    generator_version: RELEASE_GENERATOR_VERSION,
    rules_version: s.release.rulesVersion,
    release_version: s.release.version,
    release_kind: s.release.kind,
    program: s.program.code,
    files: entries,
  };
  const manifestBytes = encoder.encode(stableJson(manifest));
  return {
    files: [...files, { path: 'manifest.json', bytes: manifestBytes }],
    manifest,
    manifestSha256: await sha256Hex(manifestBytes),
  };
}
