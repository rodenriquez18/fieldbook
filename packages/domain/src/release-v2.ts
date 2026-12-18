import { redactionReport, type Redaction } from './redaction.js';
import {
  byKeys,
  sha256Hex,
  stableJson,
  toCsv,
  type BuiltRelease,
  type Cell,
  type ManifestEntry,
  type ReleaseFile,
  type ReleaseSnapshot,
  type ReleaseVariable,
} from './release.js';

/**
 * Release generator version 2 (spec: Dataset Studio). Version 1 stays unchanged and runnable: a
 * release is always rebuilt with the generator it was built with, and a newer generator always
 * makes a new release version (QA-055). Version 2 adds:
 * - several protocol versions in one release: every row carries its protocol version and unit,
 *   and the data dictionary lists each version and any unit change (QA-018);
 * - the training / held-out split side of every sample, and excluded samples with their reason;
 * - instrument series summaries and instrument attachments;
 * - the intended uses, partial runs labelled, and the compromised-evaluation label (QA-060).
 * Determinism rules are the same as version 1: stable ordering, sorted JSON keys, LF line endings,
 * UTC ISO 8601 timestamps, no build time in any data file (QA-056).
 */
export const RELEASE_GENERATOR_V2 = 'fieldbook-release/2';

export interface ProtocolV2 {
  readonly version: number;
  readonly acceptanceCriteria: string;
  readonly safetyStop: string;
  readonly photoProtocol: string;
  readonly variables: readonly ReleaseVariable[];
  readonly conditions: ReleaseSnapshot['protocol']['conditions'];
  readonly sampleGroups: ReleaseSnapshot['protocol']['sampleGroups'];
  readonly observationTemplates: ReleaseSnapshot['protocol']['observationTemplates'];
}

/** One protocol version's batch sheet recipe (decision 0006). */
export interface BatchRecipeV2 {
  readonly version: number;
  readonly ingredients: readonly {
    readonly key: string;
    readonly name: string;
    readonly unit: string;
    readonly quantity: string;
    readonly tolerancePct: string | null;
    readonly specification: string;
    /** Own amounts per condition code, where a condition sets one. */
    readonly byCondition: Readonly<Record<string, string>>;
  }[];
  readonly steps: readonly {
    readonly n: number;
    readonly instruction: string;
    readonly equipment: string | null;
    /** Timing and fields recorded at the step (ADR 0009); absent for steps without them. */
    readonly title?: string;
    readonly timed?: boolean;
    readonly plannedSeconds?: number | null;
    readonly fields?: readonly string[];
  }[];
}

/** A logger's readings during one recorded step, on the run's clock (ADR 0009). */
export interface StepSensorV2 {
  readonly runCode: string;
  readonly step: number;
  readonly variableKey: string;
  readonly unit: string | null;
  readonly readings: number;
  readonly min: string | null;
  readonly max: string | null;
  readonly mean: string | null;
  /** The reading nearest the step's end (a judgment call's moment), within 5 minutes. */
  readonly atEnd: string | null;
  readonly secondsFromEnd: string | null;
}

/**
 * A machine scanned onto a run (ADR 0009): the approved type and model, whose it is, and whether it
 * was calibrated when it was put on the run. No company equipment names or serial numbers.
 */
export interface RunEquipmentV2 {
  readonly runCode: string;
  readonly equipmentType: string;
  readonly model: string;
  readonly owner: 'tenkara' | 'partner';
  readonly calibrated: boolean;
  readonly scanMethod: 'camera' | 'typed';
  readonly attachedAt: string;
}

/** One step as recorded on one run (ADR 0009), times on the server's clock. */
export interface RunStepV2 {
  readonly runCode: string;
  readonly step: number;
  readonly title: string;
  readonly timed: boolean;
  readonly plannedSeconds: number | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  /** Device clock minus server clock when the step was sent. */
  readonly deviceOffsetMs: number;
  readonly note: string;
}

/** One ingredient charged on one run: amount and lot, and where the lot came from. */
export interface BatchChargeV2 {
  readonly runCode: string;
  readonly ingredientKey: string;
  readonly unit: string;
  readonly formulaQuantity: string;
  readonly quantity: string;
  readonly outsideTolerance: boolean;
  readonly note: string;
  readonly lot: string;
  /** From a recorded receipt (Tenkara or the company's supplier), or a lot typed at production. */
  readonly lotSource: 'tenkara' | 'supplier' | 'typed';
  readonly receivedOn: string | null;
  readonly certificateOfAnalysis: boolean;
  readonly corrected: boolean;
}

export interface ReleaseSnapshotV2 {
  readonly release: {
    readonly version: string;
    readonly kind: 'synthetic_demo' | 'commercial';
    readonly rulesVersion: string;
    readonly intendedUses: readonly string[];
    readonly compromisedLabel: boolean;
    /**
     * Parts the designer left out (spec: Dataset Studio step 3, "Choose what goes in"). The
     * outcome dataset is always included. Absent means everything, as in earlier releases.
     */
    readonly leftOut?: readonly ReleasePart[];
    /**
     * Write `evaluation_scores.csv` (spec: Evaluation scoring). Set by the worker for new builds;
     * absent in older pinned inputs, so their rebuilds stay byte-identical (QA-036).
     */
    readonly evaluationScores?: boolean;
    /**
     * Redactions required at the data rights review, already applied to this input (redaction.ts).
     * Absent in older pinned inputs, so their rebuilds stay byte-identical (QA-036).
     */
    readonly redactions?: readonly Redaction[];
  };
  readonly program: ReleaseSnapshot['program'];
  readonly protocols: readonly ProtocolV2[];
  readonly runs: readonly (ReleaseSnapshot['runs'][number] & {
    readonly protocolVersion: number;
  })[];
  readonly samples: readonly (ReleaseSnapshot['samples'][number] & {
    readonly side: 'training' | 'held_out' | null;
    readonly included: boolean;
    readonly reason: string;
  })[];
  readonly observations: ReleaseSnapshot['observations'];
  readonly evidence: ReleaseSnapshot['evidence'];
  readonly annotations: ReleaseSnapshot['annotations'];
  readonly predictions: ReleaseSnapshot['predictions'];
  readonly instrumentSeries: readonly {
    readonly runCode: string;
    readonly variableKey: string;
    readonly unit: string | null;
    readonly readingCount: number;
    readonly startedAt: string;
    readonly endedAt: string;
    readonly min: string;
    readonly max: string;
    readonly mean: string;
    readonly target: string | null;
    readonly tolerance: string | null;
    readonly secondsOutsideTolerance: string | null;
  }[];
  /**
   * Batch sheets (decision 0006). Absent in inputs pinned before batch sheets existed, so their
   * rebuilds stay byte-identical (QA-036); files are written only when an included run has charges.
   */
  readonly batch?: {
    readonly recipes: readonly BatchRecipeV2[];
    readonly charges: readonly BatchChargeV2[];
  };
  /**
   * Steps as recorded (ADR 0009). Absent in inputs pinned before steps existed, so their rebuilds
   * stay byte-identical (QA-036); files are written only when an included run recorded steps.
   */
  readonly steps?: readonly RunStepV2[];
  /** Logger readings at each step (ADR 0009); part of the instrument series. Absent in older inputs. */
  readonly stepSensors?: readonly StepSensorV2[];
  /** Machines scanned onto each run (ADR 0009). Absent in older inputs, so they rebuild the same. */
  readonly runEquipment?: readonly RunEquipmentV2[];
  /** Instrument exports as uploaded (checked for identifiers before release, QA-049). */
  readonly attachments: readonly {
    readonly runCode: string;
    readonly n: number;
    readonly bytes: Uint8Array;
  }[];
}

const encoder = new TextEncoder();

const OUTCOMES = new Set([
  'successful',
  'partially_successful',
  'failed',
  'aborted_for_safety',
  'inconclusive',
]);

/**
 * The evaluation score file (spec: Evaluation scoring: "prediction vs. verified outcome per
 * condition, so a lab can measure model accuracy immediately"). One row per locked prediction and
 * design condition. A condition is scored only where the structured prediction names an outcome
 * (`{"C1": {"outcome": "failed"}}`); the score is exact matches over the verified, included runs
 * produced after the prediction was locked (QA-038: a later prediction never scores runs already
 * started). Anything else is listed as not scored, to be compared by hand in model_predictions.json.
 */
export function evaluationScores(
  predictions: ReleaseSnapshotV2['predictions'],
  runs: readonly {
    code: string;
    conditionCode: string;
    included: boolean;
    outcome: string | null;
    producedAt: string | null;
  }[],
  synthetic: boolean,
): string {
  const conditions = [...new Set(runs.map((r) => r.conditionCode))].sort();
  const rows: Cell[][] = [];
  for (const p of [...predictions]
    .filter((x) => x.lockedAt)
    .sort(
      byKeys(
        (x) => x.lockedAt ?? '',
        (x) => x.sha256 ?? '',
      ),
    )) {
    const structured = (p.predictions ?? {}) as Record<string, unknown>;
    for (const condition of conditions) {
      const entry = structured[condition] as Record<string, unknown> | undefined;
      const predicted =
        typeof entry?.outcome === 'string' && OUTCOMES.has(entry.outcome) ? entry.outcome : null;
      const scored = runs.filter(
        (r) =>
          r.included &&
          r.conditionCode === condition &&
          r.outcome !== null &&
          r.producedAt !== null &&
          Date.parse(r.producedAt) >= Date.parse(p.lockedAt ?? ''),
      );
      const outcomes = [...new Set(scored.map((r) => r.outcome ?? ''))]
        .sort()
        .map((o) => `${o}:${scored.filter((r) => r.outcome === o).length}`)
        .join(' ');
      const matching = predicted ? scored.filter((r) => r.outcome === predicted).length : null;
      const note = !predicted
        ? 'not scored: the prediction names no outcome for this condition; compare in model_predictions.json'
        : scored.length === 0
          ? 'not scored: no verified run produced after the prediction was locked'
          : '';
      rows.push([
        p.provider,
        p.modelId,
        p.sha256 ?? '',
        p.rubricVersion,
        condition,
        predicted ?? '',
        predicted ? scored.length : '',
        matching ?? '',
        predicted && scored.length ? ((matching ?? 0) / scored.length).toFixed(3) : '',
        outcomes,
        note,
        synthetic,
      ]);
    }
  }
  return toCsv(
    [
      'provider',
      'model_id',
      'prediction_sha256',
      'rubric_version',
      'condition',
      'predicted_outcome',
      'runs_scored',
      'runs_matching',
      'score',
      'verified_outcomes',
      'note',
      'synthetic',
    ],
    rows,
  );
}

/** Optional parts of a release (the outcome dataset is always included). */
export const RELEASE_PARTS = [
  'evaluation_set',
  'expert_annotations',
  'evidence_files',
  'instrument_series',
] as const;
export type ReleasePart = (typeof RELEASE_PARTS)[number];

export async function buildReleaseV2(s: ReleaseSnapshotV2): Promise<BuiltRelease> {
  const synthetic = s.release.kind === 'synthetic_demo';
  const leftOut = new Set<ReleasePart>(s.release.leftOut ?? []);
  const has = (part: ReleasePart) => !leftOut.has(part);
  const scores =
    s.release.evaluationScores === true &&
    has('evaluation_set') &&
    s.predictions.some((p) => p.lockedAt);
  const banner = synthetic
    ? 'SYNTHETIC DEMO DATA. Not real experimental results. Never for sale, training or evaluation.'
    : '';
  const compromised = s.release.compromisedLabel
    ? 'COMPROMISED EVALUATION SET: part of this held-out data was previously released to this buyer for training. Do not report it as clean evaluation.'
    : '';
  const included = new Set(s.runs.filter((r) => r.included).map((r) => r.code));
  const sampleIn = new Set(
    s.samples.filter((x) => x.included && included.has(x.runCode)).map((x) => x.code),
  );
  const sideOf = new Map(s.samples.map((x) => [x.code, x.side]));
  const versionOf = new Map(s.runs.map((r) => [r.code, r.protocolVersion]));
  const runs = [...s.runs].sort(byKeys((r) => r.code));
  const protocols = [...s.protocols].sort(byKeys((p) => p.version));
  const varsOf = new Map(
    protocols.map((p) => [p.version, new Map(p.variables.map((v) => [v.key, v]))]),
  );
  const allVars = new Map<string, ReleaseVariable>();
  for (const p of protocols)
    for (const v of p.variables) if (!allVars.has(v.key)) allVars.set(v.key, v);
  const variables = [...allVars.values()].sort(byKeys((v) => v.key));
  const productionKeys = variables.filter(
    (v) => v.stage !== 'observation' && v.dataType !== 'photo',
  );
  const observationKeys = variables.filter(
    (v) => v.stage === 'observation' && v.dataType !== 'photo',
  );
  const unitOf = (version: number | undefined, key: string) =>
    (version !== undefined ? varsOf.get(version)?.get(key)?.unit : undefined) ??
    allVars.get(key)?.unit ??
    null;

  const samples = s.samples.filter((x) => sampleIn.has(x.code)).sort(byKeys((x) => x.code));
  const observations = s.observations
    .filter((o) => included.has(o.runCode) && sampleIn.has(o.sampleCode))
    .sort(
      byKeys(
        (o) => o.sampleCode,
        (o) => (o.kind === 'scheduled' ? 0 : 1),
        (o) => o.dayOffset ?? -1,
        (o) => o.submittedAt,
      ),
    );
  const evidence = s.evidence
    .filter((e) => included.has(e.runCode) && sampleIn.has(e.sampleCode))
    .sort(
      byKeys(
        (e) => e.sampleCode,
        (e) => e.dayOffset ?? -1,
        (e) => e.originalSha256,
        (e) => e.id,
      ),
    );
  const evidenceNames = new Map<string, string>();
  const perSlot = new Map<string, number>();
  for (const e of evidence) {
    const slot = `${e.sampleCode}-${e.dayOffset === null ? 'unscheduled' : `day${String(e.dayOffset).padStart(2, '0')}`}`;
    const n = (perSlot.get(slot) ?? 0) + 1;
    perSlot.set(slot, n);
    evidenceNames.set(e.id, `evidence/${slot}-${n}.${e.extension}`);
  }

  const charges = (s.batch?.charges ?? [])
    .filter((c) => included.has(c.runCode))
    .sort(
      byKeys(
        (c) => c.runCode,
        (c) => c.ingredientKey,
      ),
    );
  const usedVersions = new Set(charges.map((c) => versionOf.get(c.runCode)));
  const recipes = (s.batch?.recipes ?? [])
    .filter((r) => usedVersions.has(r.version))
    .sort(byKeys((r) => r.version));

  const runSteps = (s.steps ?? [])
    .filter((x) => included.has(x.runCode))
    .sort(
      byKeys(
        (x) => x.runCode,
        (x) => x.step,
      ),
    );
  const roleOf = new Map(
    protocols.flatMap((p) =>
      p.variables.map((v): [string, string] => [`${p.version}:${v.key}`, v.role]),
    ),
  );
  const stepValues = runs
    .filter((r) => r.included)
    .flatMap((r) =>
      r.measurements
        .filter((m) => m.step !== undefined)
        .map((m) => ({
          run: r,
          m,
          role: roleOf.get(`${r.protocolVersion}:${m.variableKey}`) ?? '',
        })),
    )
    .sort(
      byKeys(
        (x) => x.run.code,
        (x) => x.m.step ?? 0,
        (x) => x.m.variableKey,
      ),
    );

  const files: ReleaseFile[] = [];
  const text = (path: string, body: string) => files.push({ path, bytes: encoder.encode(body) });
  const notices = [banner, compromised].filter(Boolean).map((b) => `**${b}**`);
  const versions = protocols.map((p) => p.version).join(', ');

  text(
    'README.md',
    [
      `# Program ${s.program.code}: ${s.program.name}`,
      '',
      ...notices.flatMap((n) => [n, '']),
      `Release ${s.release.version} (${s.release.kind}). Protocol versions ${versions}.`,
      `Intended uses: ${s.release.intendedUses.length ? s.release.intendedUses.join(', ') : 'none declared'}.`,
      `Generator ${RELEASE_GENERATOR_V2}; anonymisation rules ${s.release.rulesVersion}.`,
      '',
      '## Files',
      '',
      '- `protocol.json`: every protocol version the included runs followed',
      '- `experiments.csv`: one row per run: protocol version, outcome, data quality, target vs actual',
      '- `samples.csv`: every included sample with its training / held-out side',
      '- `observations.csv`: every observation value, with protocol version and split side',
      ...(charges.length
        ? [
            '- `batch_sheets.csv`: per run and ingredient, the formula amount, the amount charged and its lot',
            "- `batch_recipes.json`: each protocol version's recipe and numbered process steps",
          ]
        : []),
      ...(runSteps.length
        ? [
            '- `run_steps.csv`: each timed or recording step of a run: start, finish and duration on one clock',
            '- `step_values.csv`: the values recorded at a step, judgment calls among them, with the moment',
          ]
        : []),
      ...(has('instrument_series') && (s.stepSensors ?? []).some((x) => included.has(x.runCode))
        ? [
            '- `step_sensors.csv`: logger readings during each step and at its end (a judgment call’s moment)',
          ]
        : []),
      ...((s.runEquipment ?? []).some((x) => included.has(x.runCode))
        ? [
            '- `run_equipment.csv`: the machines and sensors scanned onto each run, and whether each was calibrated',
          ]
        : []),
      ...(has('instrument_series')
        ? [
            '- `instrument_series.csv`: instrument and time-series summaries per run and variable',
            '- `attachments/`: instrument exports as uploaded',
          ]
        : []),
      ...(has('evidence_files')
        ? ['- `evidence/`: metadata-scrubbed copies of the photos, named by sample and day']
        : []),
      ...(has('expert_annotations')
        ? ['- `expert_annotations.csv`: graded expert annotations (level is exported)']
        : []),
      ...(has('evaluation_set')
        ? [
            '- `model_predictions.json`: locked model predictions and the verified outcomes per condition',
            ...(scores
              ? [
                  '- `evaluation_scores.csv`: each locked prediction against the verified outcomes per condition',
                ]
              : []),
          ]
        : []),
      '- `data_dictionary.md`: every field per protocol version, with unit, method and allowed values',
      '- `quality_report.md`: included and excluded runs and samples with reasons',
      '- `manifest.json`: every file with its size and SHA-256',
      '',
      ...(leftOut.size
        ? [
            `Left out of this release by choice: ${RELEASE_PARTS.filter((p) => leftOut.has(p))
              .map((p) => p.replace('_', ' '))
              .join(', ')}.`,
            '',
          ]
        : []),
      'Outcome and data quality are independent: a Failed run with verified data is included.',
      'Each row carries its own protocol version and unit. Timestamps are ISO 8601 in UTC. Manufacturers appear only as codes.',
      '',
    ].join('\n'),
  );

  text(
    'protocol.json',
    stableJson({
      synthetic,
      program: s.program,
      protocol_versions: protocols.map((p) => ({
        protocol_version: p.version,
        acceptance_criteria: p.acceptanceCriteria,
        safety_stop: p.safetyStop,
        photo_protocol: p.photoProtocol,
        variables: [...p.variables].sort(byKeys((v) => v.key)),
        design_conditions: [...p.conditions].sort(byKeys((c) => c.code)),
        sample_groups: [...p.sampleGroups].sort(byKeys((g) => g.name)),
        observation_schedule: [...p.observationTemplates].sort(
          byKeys(
            (t) => t.dayOffset,
            (t) => t.sampleGroup ?? '',
          ),
        ),
      })),
    }),
  );

  const includedRuns = runs.filter((r) => r.included);
  text(
    'experiments.csv',
    toCsv(
      [
        'run',
        'protocol_version',
        'condition',
        'manufacturer',
        'produced_at',
        'outcome',
        'data_quality',
        'partial',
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
      includedRuns.map((r) => [
        r.code,
        r.protocolVersion,
        r.conditionCode,
        r.manufacturerCode,
        r.producedAt,
        r.outcome,
        r.qualityStatus,
        r.qualityStatus === 'incomplete',
        r.expertStatus,
        r.sourceRevision,
        ...productionKeys.flatMap((v) => {
          const m = r.measurements.find((x) => x.variableKey === v.key);
          return [
            m?.target ?? null,
            m?.value ?? null,
            m ? (m.unit ?? unitOf(r.protocolVersion, v.key)) : null,
            m?.note ?? '',
          ];
        }),
        synthetic,
      ]),
    ),
  );

  text(
    'samples.csv',
    toCsv(
      [
        'sample',
        'run',
        'protocol_version',
        'sample_group',
        'storage_condition',
        'status',
        'split',
        'synthetic',
      ],
      samples.map((x) => [
        x.code,
        x.runCode,
        versionOf.get(x.runCode) ?? null,
        x.group,
        x.storageCondition,
        x.status,
        x.side ?? 'unassigned',
        synthetic,
      ]),
    ),
  );

  text(
    'observations.csv',
    toCsv(
      [
        'sample',
        'run',
        'protocol_version',
        'split',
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
          .map((v): Cell[] => [
            o.sampleCode,
            o.runCode,
            versionOf.get(o.runCode) ?? null,
            sideOf.get(o.sampleCode) ?? 'unassigned',
            o.kind,
            o.dayOffset,
            o.actualDayOffset,
            o.late,
            o.submittedAt,
            o.status,
            v.variableKey,
            v.value,
            v.unit ?? unitOf(versionOf.get(o.runCode), v.variableKey),
            v.outOfExpectedRange,
            v.note,
            synthetic,
          ]),
      ),
    ),
  );

  if (charges.length) {
    text(
      'batch_sheets.csv',
      toCsv(
        [
          'run',
          'protocol_version',
          'ingredient',
          'unit',
          'formula_quantity',
          'charged_quantity',
          'outside_tolerance',
          'note',
          'lot',
          'lot_source',
          'received_on',
          'certificate_of_analysis',
          'corrected',
          'synthetic',
        ],
        charges.map((c): Cell[] => [
          c.runCode,
          versionOf.get(c.runCode) ?? null,
          c.ingredientKey,
          c.unit,
          c.formulaQuantity,
          c.quantity,
          c.outsideTolerance,
          c.note,
          c.lot,
          c.lotSource,
          c.receivedOn,
          c.certificateOfAnalysis,
          c.corrected,
          synthetic,
        ]),
      ),
    );
    text(
      'batch_recipes.json',
      stableJson({
        synthetic,
        recipes: recipes.map((r) => ({
          protocol_version: r.version,
          ingredients: [...r.ingredients].sort(byKeys((i) => i.key)).map((i) => ({
            key: i.key,
            name: i.name,
            unit: i.unit,
            quantity_per_batch: i.quantity,
            tolerance_percent: i.tolerancePct,
            specification: i.specification,
            by_condition: i.byCondition,
          })),
          process_steps: [...r.steps].sort(byKeys((x) => x.n)).map((x) => ({
            step: x.n,
            instruction: x.instruction,
            equipment: x.equipment,
            ...(x.title !== undefined
              ? {
                  title: x.title,
                  timed: x.timed ?? false,
                  planned_seconds: x.plannedSeconds ?? null,
                  fields: [...(x.fields ?? [])],
                }
              : {}),
          })),
        })),
      }),
    );
  }

  if (runSteps.length) {
    const seconds = (a: string | null, b: string | null) =>
      a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 1000) : null;
    text(
      'run_steps.csv',
      toCsv(
        [
          'run',
          'protocol_version',
          'step',
          'title',
          'timed',
          'planned_seconds',
          'started_at',
          'ended_at',
          'seconds',
          'device_offset_ms',
          'note',
          'synthetic',
        ],
        runSteps.map((x): Cell[] => [
          x.runCode,
          versionOf.get(x.runCode) ?? null,
          x.step,
          x.title,
          x.timed,
          x.plannedSeconds,
          x.startedAt,
          x.endedAt,
          seconds(x.startedAt, x.endedAt),
          x.deviceOffsetMs,
          x.note,
          synthetic,
        ]),
      ),
    );
    text(
      'step_values.csv',
      toCsv(
        [
          'run',
          'protocol_version',
          'step',
          'field',
          'role',
          'value',
          'unit',
          'recorded_at',
          'note',
          'synthetic',
        ],
        stepValues.map(({ run, m, role }): Cell[] => [
          run.code,
          run.protocolVersion,
          m.step ?? null,
          m.variableKey,
          role,
          m.value,
          m.unit,
          m.recordedAt ?? null,
          m.note,
          synthetic,
        ]),
      ),
    );
  }

  const stepSensors = has('instrument_series')
    ? (s.stepSensors ?? [])
        .filter((x) => included.has(x.runCode))
        .sort(
          byKeys(
            (x) => x.runCode,
            (x) => x.step,
            (x) => x.variableKey,
          ),
        )
    : [];
  if (stepSensors.length)
    text(
      'step_sensors.csv',
      toCsv(
        [
          'run',
          'step',
          'variable',
          'unit',
          'readings',
          'min',
          'max',
          'mean',
          'at_end',
          'seconds_from_end',
          'synthetic',
        ],
        stepSensors.map((x): Cell[] => [
          x.runCode,
          x.step,
          x.variableKey,
          x.unit,
          x.readings,
          x.min,
          x.max,
          x.mean,
          x.atEnd,
          x.secondsFromEnd,
          synthetic,
        ]),
      ),
    );

  const runEquipment = (s.runEquipment ?? [])
    .filter((x) => included.has(x.runCode))
    .sort(
      byKeys(
        (x) => x.runCode,
        (x) => x.attachedAt,
        (x) => x.equipmentType,
        (x) => x.model,
      ),
    );
  if (runEquipment.length)
    text(
      'run_equipment.csv',
      toCsv(
        [
          'run',
          'equipment_type',
          'model',
          'owner',
          'calibrated',
          'scan_method',
          'attached_at',
          'synthetic',
        ],
        runEquipment.map((x): Cell[] => [
          x.runCode,
          x.equipmentType,
          x.model,
          x.owner,
          x.calibrated,
          x.scanMethod,
          x.attachedAt,
          synthetic,
        ]),
      ),
    );

  if (has('instrument_series'))
    text(
      'instrument_series.csv',
      toCsv(
        [
          'run',
          'variable',
          'unit',
          'readings',
          'started_at',
          'ended_at',
          'min',
          'max',
          'mean',
          'target',
          'tolerance',
          'seconds_outside_tolerance',
          'synthetic',
        ],
        s.instrumentSeries
          .filter((x) => included.has(x.runCode))
          .sort(
            byKeys(
              (x) => x.runCode,
              (x) => x.variableKey,
              (x) => x.startedAt,
            ),
          )
          .map((x) => [
            x.runCode,
            x.variableKey,
            x.unit,
            x.readingCount,
            x.startedAt,
            x.endedAt,
            x.min,
            x.max,
            x.mean,
            x.target,
            x.tolerance,
            x.secondsOutsideTolerance,
            synthetic,
          ]),
      ),
    );

  for (const a of [...(has('instrument_series') ? s.attachments : [])]
    .filter((x) => included.has(x.runCode))
    .sort(
      byKeys(
        (x) => x.runCode,
        (x) => x.n,
      ),
    )) {
    files.push({ path: `attachments/${a.runCode}-${a.n}.csv`, bytes: a.bytes });
  }
  for (const e of has('evidence_files') ? evidence : [])
    files.push({ path: evidenceNames.get(e.id) ?? '', bytes: e.bytes });

  if (has('expert_annotations'))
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
  for (const r of includedRuns)
    (outcomesByCondition[r.conditionCode] ??= []).push(
      `${r.code}: ${r.outcome ?? 'not confirmed'}`,
    );
  if (has('evaluation_set'))
    text(
      'model_predictions.json',
      stableJson({
        synthetic,
        compromised_evaluation: s.release.compromisedLabel,
        predictions: [...s.predictions].sort(
          byKeys(
            (p) => p.predictedAt,
            (p) => p.sha256 ?? '',
          ),
        ),
        verified_outcomes_by_condition: outcomesByCondition,
      }),
    );
  if (scores)
    text(
      'evaluation_scores.csv',
      evaluationScores(
        s.predictions,
        runs.map((r) => ({
          code: r.code,
          conditionCode: r.conditionCode,
          included: r.included,
          outcome: r.outcome,
          producedAt: r.producedAt,
        })),
        synthetic,
      ),
    );

  const unitChanges = variables.flatMap((v) => {
    const units = protocols.map(
      (p) => `v${p.version} ${varsOf.get(p.version)?.get(v.key)?.unit ?? '—'}`,
    );
    const distinct = new Set(protocols.map((p) => varsOf.get(p.version)?.get(v.key)?.unit ?? null));
    return distinct.size > 1
      ? [
          `- \`${v.key}\`: the unit differs between versions (${units.join('; ')}); each row states its own unit.`,
        ]
      : [];
  });
  text(
    'data_dictionary.md',
    [
      '# Data dictionary',
      '',
      ...notices.flatMap((n) => [n, '']),
      ...protocols.flatMap((p) => [
        `## Protocol version ${p.version}`,
        '',
        '| Field | Role | Type | Unit | Recorded at | Method | Allowed / expected values |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        ...[...p.variables].sort(byKeys((v) => v.key)).map((v) => {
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
      ]),
      ...(unitChanges.length
        ? ['## Unit changes between protocol versions', '', ...unitChanges, '']
        : []),
      '## Common columns',
      '',
      '- `protocol_version`: the protocol version the run followed.',
      '- `outcome`: what happened to the product (successful, partially_successful, failed, aborted_for_safety, inconclusive)',
      '- `data_quality`: whether the record can be trusted (verified, incomplete...). Independent of the outcome.',
      '- `partial`: true for an Incomplete run included under the partial-data policy.',
      '- `split`: training or held_out (evaluation); groups never straddle both sides.',
      '- `*_target` / `*_actual`: the design target and the value actually achieved; a deviation has a note.',
      '- `level` (annotations): observed_fact, interpretation, hypothesis or supported_causal_conclusion.',
      '- `synthetic`: true for synthetic demo data.',
      ...(runSteps.length
        ? [
            '',
            '## Steps and judgment calls',
            '',
            '- Times are on the server’s clock: the device’s own time corrected by `device_offset_ms` (device minus server) when the step was sent.',
            '- `seconds`: from start to finish of a timed step; `planned_seconds`: what the protocol planned.',
            '- `role` = `judgment`: the operator’s own call at that moment (for example whether a mix is done, what they saw and felt, how sure on 1 to 5). A call that later proves wrong is still valid data.',
          ]
        : []),
      ...(charges.length
        ? [
            '',
            '## Batch sheets',
            '',
            "- `formula_quantity`: the recipe amount for the run's condition; `charged_quantity`: the amount actually charged, in `unit`.",
            "- `outside_tolerance`: the charge is further from the formula amount than the recipe's tolerance; it has a note.",
            '- `lot`: the supplier lot charged. `lot_source`: `tenkara` or `supplier` when the lot was recorded on receipt (with `received_on` and whether a certificate of analysis is on file), `typed` when it was entered at production.',
            '- `corrected`: the charge was corrected after production, with a recorded reason.',
          ]
        : []),
      '',
    ].join('\n'),
  );

  const excludedSamples = s.samples
    .filter((x) => included.has(x.runCode) && !x.included)
    .sort(byKeys((x) => x.code));
  text(
    'quality_report.md',
    [
      '# Quality report',
      '',
      ...notices.flatMap((n) => [n, '']),
      `Intended uses: ${s.release.intendedUses.length ? s.release.intendedUses.join(', ') : 'none declared'}.`,
      `Runs in scope: ${runs.length}. Included: ${includedRuns.length}. Partial (Incomplete): ${includedRuns.filter((r) => r.qualityStatus === 'incomplete').length}.`,
      '',
      '| Run | Protocol version | Included | Reason | Data quality | Outcome | Flags |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...runs.map(
        (r) =>
          `| ${r.code} | ${r.protocolVersion} | ${r.included ? 'yes' : 'no'} | ${r.reason} | ${r.qualityStatus} | ${r.outcome ?? ''} | ${r.flagCount} |`,
      ),
      '',
      ...(excludedSamples.length
        ? [
            '## Samples left out',
            '',
            '| Sample | Split | Reason |',
            '| --- | --- | --- |',
            ...excludedSamples.map(
              (x) => `| ${x.code} | ${x.side ?? 'unassigned'} | ${x.reason} |`,
            ),
            '',
          ]
        : []),
      ...redactionReport(s.release.redactions ?? []),
      'Invalid runs are never included; they are listed here with the reason. Sign-offs are recorded with the release.',
      '',
    ].join('\n'),
  );

  files.sort(byKeys((f) => f.path));
  const entries: ManifestEntry[] = [];
  for (const f of files)
    entries.push({ path: f.path, bytes: f.bytes.byteLength, sha256: await sha256Hex(f.bytes) });
  const manifest = {
    generator_version: RELEASE_GENERATOR_V2,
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

// ---------------------------------------------------------------------------
// Automatic checks (spec: Dataset Studio, steps 4 and 6)
// ---------------------------------------------------------------------------
export interface ReleaseCheck {
  readonly check: 'identifiers' | 'photo_metadata' | 'units' | 'orphans' | 'manifest';
  readonly passed: boolean;
  readonly detail: string;
}

const decoder = new TextDecoder();
const isText = (path: string) => /\.(csv|json|md|txt|tsv)$/i.test(path);

/** A JPEG that still carries EXIF (APP1 "Exif") or XMP metadata. */
export function jpegHasMetadata(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1] ?? 0;
    const len = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (marker === 0xda) break; // start of scan: no more metadata segments
    if (marker === 0xe1) {
      const head = decoder.decode(bytes.slice(i + 4, i + 4 + 29));
      if (head.startsWith('Exif') || head.startsWith('http://ns.adobe.com/xap')) return true;
    }
    i += 2 + len;
  }
  return false;
}

/**
 * Checks a built release before anyone can release it: no company names, people, sites or contacts
 * in any data file or instrument attachment (QA-019, QA-049); photos carry no device or location
 * metadata; every unit matches its protocol version (QA-018); no orphan samples or observations;
 * every file is in the manifest.
 */
export function checkRelease(
  s: ReleaseSnapshotV2,
  built: BuiltRelease,
  identifiers: readonly string[],
): ReleaseCheck[] {
  const needles = [...new Set(identifiers.map((x) => x.trim()).filter((x) => x.length >= 4))];
  const found: string[] = [];
  for (const f of built.files) {
    if (!isText(f.path) || f.path === 'manifest.json') continue;
    const body = decoder.decode(f.bytes).toLowerCase();
    for (const n of needles)
      if (body.includes(n.toLowerCase()))
        found.push(`${f.path} contains an identifier (${n.slice(0, 2)}…)`);
  }
  const withMetadata = built.files
    .filter((f) => f.path.startsWith('evidence/') && jpegHasMetadata(f.bytes))
    .map((f) => f.path);

  const unitOf = new Map(
    s.protocols.map((p) => [p.version, new Map(p.variables.map((v) => [v.key, v.unit]))]),
  );
  const badUnits: string[] = [];
  for (const r of s.runs.filter((x) => x.included)) {
    for (const m of r.measurements) {
      const expected = unitOf.get(r.protocolVersion)?.get(m.variableKey);
      if (expected !== undefined && m.unit !== null && expected !== null && m.unit !== expected)
        badUnits.push(
          `${r.code} ${m.variableKey}: ${m.unit} (protocol v${r.protocolVersion} uses ${expected})`,
        );
    }
  }
  const runCodes = new Set(s.runs.map((r) => r.code));
  const sampleCodes = new Set(s.samples.map((x) => x.code));
  const orphans = [
    ...s.samples.filter((x) => !runCodes.has(x.runCode)).map((x) => `sample ${x.code}`),
    ...s.observations
      .filter((o) => !sampleCodes.has(o.sampleCode))
      .map((o) => `observation of ${o.sampleCode}`),
  ];
  const listed = new Set(built.manifest.files.map((f) => f.path));
  const unlisted = built.files
    .filter((f) => f.path !== 'manifest.json' && !listed.has(f.path))
    .map((f) => f.path);

  return [
    {
      check: 'identifiers',
      passed: found.length === 0,
      detail: found.length ? found.join('; ') : 'no identifiers found',
    },
    {
      check: 'photo_metadata',
      passed: withMetadata.length === 0,
      detail: withMetadata.length
        ? `metadata left in ${withMetadata.join(', ')}`
        : 'no photo metadata',
    },
    {
      check: 'units',
      passed: badUnits.length === 0,
      detail: badUnits.length ? badUnits.join('; ') : 'units match their protocol versions',
    },
    {
      check: 'orphans',
      passed: orphans.length === 0,
      detail: orphans.length ? orphans.join('; ') : 'no orphan samples or observations',
    },
    {
      check: 'manifest',
      passed: unlisted.length === 0,
      detail: unlisted.length
        ? `not in the manifest: ${unlisted.join(', ')}`
        : 'every file is in the manifest',
    },
  ];
}
