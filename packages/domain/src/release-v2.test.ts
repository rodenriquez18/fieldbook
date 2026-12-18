import { describe, expect, it } from 'vitest';
import { applyRedactions } from './redaction.js';
import { buildRelease, type ReleaseSnapshot } from './release.js';
import {
  buildReleaseV2,
  checkRelease,
  jpegHasMetadata,
  RELEASE_GENERATOR_V2,
  type ReleaseSnapshotV2,
} from './release-v2.js';

const variable = (key: string, unit: string | null, stage = 'production') => ({
  key,
  name: key.replace('_', ' '),
  role: stage === 'production' ? 'independent' : 'dependent',
  dataType: stage === 'production' ? 'number' : 'boolean',
  unit,
  stage,
  method: 'Gauge',
  target: null,
  tolerance: null,
  levels: null,
  choices: null,
  expectedMin: null,
  expectedMax: null,
});
const protocol = (version: number, tempUnit: string) => ({
  version,
  acceptanceCriteria: 'No blistering',
  safetyStop: 'Fumes',
  photoProtocol: 'Card in frame',
  variables: [variable('cure_temperature', tempUnit), variable('blistering', null, 'observation')],
  conditions: [
    {
      code: 'C1',
      label: '25 °C',
      isControl: false,
      targets: { cure_temperature: 25 },
      replicates: 2,
    },
  ],
  sampleGroups: [{ name: 'Panel', samplesPerRun: 2, container: 'Steel', storage: '90 % RH' }],
  observationTemplates: [
    {
      dayOffset: 0,
      windowDays: 1,
      lateLimitDays: 2,
      variableKeys: ['blistering'],
      photoRequired: false,
    },
  ],
});
const run = (code: string, version: number, unit: string, value: string, quality = 'verified') => ({
  code,
  protocolVersion: version,
  conditionCode: 'C1',
  manufacturerCode: 'MFR-001',
  included: true,
  reason: quality === 'incomplete' ? 'incomplete, included as partial' : 'verified',
  sourceRevision: 3,
  qualityStatus: quality,
  outcome: 'failed',
  expertStatus: 'verified',
  producedAt: '2026-12-01T08:00:00.000Z',
  measurements: [
    {
      variableKey: 'cure_temperature',
      target: '25',
      value,
      unit,
      note: '',
      outsideTolerance: false,
      outOfExpectedRange: false,
    },
  ],
  flagCount: 0,
});

export const fixture: ReleaseSnapshotV2 = {
  release: {
    version: '1.0',
    kind: 'commercial',
    rulesVersion: 'anonymise/v1',
    intendedUses: ['ai_training'],
    compromisedLabel: false,
  },
  program: { code: '101', name: 'Coating durability', type: 'real' },
  protocols: [protocol(2, '°F'), protocol(1, '°C')],
  runs: [run('R002', 2, '°F', '77'), run('R001', 1, '°C', '25', 'incomplete')],
  samples: [
    {
      code: 'FB-101-R001-S01',
      runCode: 'R001',
      group: 'Panel',
      storageCondition: '90 % RH',
      status: 'active',
      side: 'training',
      included: true,
      reason: 'included',
    },
    {
      code: 'FB-101-R002-S01',
      runCode: 'R002',
      group: 'Panel',
      storageCondition: '90 % RH',
      status: 'active',
      side: 'training',
      included: true,
      reason: 'included',
    },
    {
      code: 'FB-101-R002-S02',
      runCode: 'R002',
      group: 'Panel',
      storageCondition: '90 % RH',
      status: 'active',
      side: 'held_out',
      included: false,
      reason: 'held-out evaluation sample: excluded from training',
    },
  ],
  observations: [
    {
      sampleCode: 'FB-101-R002-S02',
      runCode: 'R002',
      kind: 'scheduled',
      dayOffset: 0,
      actualDayOffset: '0',
      late: false,
      submittedAt: '2026-12-01T09:00:00.000Z',
      status: 'verified',
      values: [
        { variableKey: 'blistering', value: true, unit: null, note: '', outOfExpectedRange: false },
      ],
    },
    {
      sampleCode: 'FB-101-R002-S01',
      runCode: 'R002',
      kind: 'scheduled',
      dayOffset: 0,
      actualDayOffset: '0',
      late: false,
      submittedAt: '2026-12-01T09:00:00.000Z',
      status: 'verified',
      values: [
        {
          variableKey: 'blistering',
          value: false,
          unit: null,
          note: '',
          outOfExpectedRange: false,
        },
      ],
    },
  ],
  evidence: [],
  annotations: [],
  predictions: [],
  instrumentSeries: [
    {
      runCode: 'R002',
      variableKey: 'cure_temperature',
      unit: '°F',
      readingCount: 5,
      startedAt: '2026-12-01T08:00:00.000Z',
      endedAt: '2026-12-01T08:20:00.000Z',
      min: '77',
      max: '86',
      mean: '78.8',
      target: '77',
      tolerance: '3.6',
      secondsOutsideTolerance: '300',
    },
  ],
  attachments: [
    {
      runCode: 'R002',
      n: 1,
      bytes: new TextEncoder().encode('Time,Temp (F)\n2026-12-01 08:00,77\n'),
    },
  ],
};

const read = async (s: ReleaseSnapshotV2, path: string) =>
  new TextDecoder().decode((await buildReleaseV2(s)).files.find((f) => f.path === path)?.bytes);

describe('release generator v2', () => {
  it('QA-018: rows carry their protocol version and unit; the dictionary lists each version and the unit change', async () => {
    const experiments = await read(fixture, 'experiments.csv');
    expect(experiments).toContain(
      'R001,1,C1,MFR-001,2026-12-01T08:00:00.000Z,failed,incomplete,true,verified,3,25,25,°C,',
    );
    expect(experiments).toContain(
      'R002,2,C1,MFR-001,2026-12-01T08:00:00.000Z,failed,verified,false,verified,3,25,77,°F,',
    );
    const dictionary = await read(fixture, 'data_dictionary.md');
    expect(dictionary).toContain('## Protocol version 1');
    expect(dictionary).toContain('## Protocol version 2');
    expect(dictionary).toContain(
      '`cure_temperature`: the unit differs between versions (v1 °C; v2 °F)',
    );
  });

  it('QA-039: a held-out sample left out of a training release is absent from the data and listed with its reason', async () => {
    expect(await read(fixture, 'samples.csv')).not.toContain('FB-101-R002-S02');
    expect(await read(fixture, 'observations.csv')).not.toContain('FB-101-R002-S02');
    expect(await read(fixture, 'quality_report.md')).toContain(
      '| FB-101-R002-S02 | held_out | held-out evaluation sample: excluded from training |',
    );
    expect(await read(fixture, 'samples.csv')).toContain(
      'FB-101-R002-S01,R002,2,Panel,90 % RH,active,training,false',
    );
  });

  it('QA-020: an Incomplete run is labelled partial', async () => {
    expect(await read(fixture, 'quality_report.md')).toContain('Partial (Incomplete): 1');
  });

  it('QA-060: a compromised evaluation set is labelled in the files', async () => {
    const labelled = {
      ...fixture,
      release: { ...fixture.release, intendedUses: ['evaluation'], compromisedLabel: true },
    };
    expect(await read(labelled, 'README.md')).toContain('COMPROMISED EVALUATION SET');
    expect(await read(labelled, 'model_predictions.json')).toContain(
      '"compromised_evaluation": true',
    );
  });

  it('parts the designer leaves out are absent, named in the README, and the outcome dataset stays', async () => {
    const full = await buildReleaseV2(fixture);
    const lean = await buildReleaseV2({
      ...fixture,
      release: {
        ...fixture.release,
        leftOut: ['evaluation_set', 'expert_annotations', 'instrument_series'],
      },
    });
    const paths = lean.files.map((f) => f.path);
    expect(paths).not.toContain('model_predictions.json');
    expect(paths).not.toContain('expert_annotations.csv');
    expect(paths).not.toContain('instrument_series.csv');
    expect(paths.some((p) => p.startsWith('attachments/'))).toBe(false);
    for (const p of ['experiments.csv', 'samples.csv', 'observations.csv', 'quality_report.md'])
      expect(paths).toContain(p);
    const readme = new TextDecoder().decode(lean.files.find((f) => f.path === 'README.md')?.bytes);
    expect(readme).toContain(
      'Left out of this release by choice: evaluation set, expert annotations, instrument series.',
    );
    expect(readme).not.toContain('model_predictions.json');
    expect(full.files.map((f) => f.path)).toContain('model_predictions.json');
    expect(lean.manifestSha256).not.toBe(full.manifestSha256);
  });

  it('an empty left-out list builds exactly what an older release built (QA-036)', async () => {
    const a = await buildReleaseV2(fixture);
    const b = await buildReleaseV2({ ...fixture, release: { ...fixture.release, leftOut: [] } });
    expect(b.manifestSha256).toBe(a.manifestSha256);
  });

  it('batch sheets (decision 0006): charges of included runs, the recipe of the versions used', async () => {
    const charge = (runCode: string, key: string, quantity: string) => ({
      runCode,
      ingredientKey: key,
      unit: 'kg',
      formulaQuantity: '12',
      quantity,
      outsideTolerance: quantity !== '12',
      note: quantity !== '12' ? 'extra to reach viscosity' : '',
      lot: `L-${runCode}`,
      lotSource: 'supplier' as const,
      receivedOn: '2026-12-01',
      certificateOfAnalysis: true,
      corrected: false,
    });
    const [first] = fixture.runs;
    if (!first) throw new Error('fixture has runs');
    const withBatch: ReleaseSnapshotV2 = {
      ...fixture,
      runs: [...fixture.runs, { ...first, code: 'R009', included: false }],
      batch: {
        recipes: [
          {
            version: 2,
            ingredients: [
              {
                key: 'resin',
                name: 'Resin',
                unit: 'kg',
                quantity: '10',
                tolerancePct: '2',
                specification: '',
                byCondition: { C2: '12' },
              },
            ],
            steps: [{ n: 1, instruction: 'Mix 10 min', equipment: 'High-shear mixer HSM-20' }],
          },
          { version: 7, ingredients: [], steps: [] },
        ],
        charges: [charge('R002', 'resin', '13'), charge('R009', 'resin', '12')],
      },
    };
    const csv = await read(withBatch, 'batch_sheets.csv');
    expect(csv).toContain(
      'R002,2,resin,kg,12,13,true,extra to reach viscosity,L-R002,supplier,2026-12-01,true,false',
    );
    expect(csv).not.toContain('R009');
    const recipes = JSON.parse(await read(withBatch, 'batch_recipes.json')) as {
      recipes: { protocol_version: number; process_steps: { equipment: string }[] }[];
    };
    expect(recipes.recipes.map((r) => r.protocol_version)).toEqual([2]);
    expect(recipes.recipes[0]?.process_steps[0]?.equipment).toBe('High-shear mixer HSM-20');
    expect(await read(withBatch, 'README.md')).toContain('batch_sheets.csv');
    expect(await read(withBatch, 'data_dictionary.md')).toContain('## Batch sheets');
  });

  it('steps and judgment calls (ADR 0009): timings on one clock and the values recorded at each step', async () => {
    const [first] = fixture.runs;
    if (!first) throw new Error('fixture has runs');
    const step = (runCode: string, n: number) => ({
      runCode,
      step: n,
      title: n === 1 ? 'Dry mix' : 'Hand squeeze call',
      timed: n === 1,
      plannedSeconds: n === 1 ? 120 : null,
      startedAt: n === 1 ? '2026-12-01T08:00:00.000Z' : null,
      endedAt: n === 1 ? '2026-12-01T08:02:05.000Z' : '2026-12-01T08:04:00.000Z',
      deviceOffsetMs: 30000,
      note: n === 1 ? 'Small lumps' : '',
    });
    const withSteps: ReleaseSnapshotV2 = {
      ...fixture,
      runs: [
        {
          ...first,
          measurements: [
            ...first.measurements.map((m) => ({
              ...m,
              step: 2,
              recordedAt: '2026-12-01T08:04:00.000Z',
            })),
          ],
        },
        ...fixture.runs.slice(1),
        { ...first, code: 'R009', included: false },
      ],
      steps: [step(first.code, 2), step(first.code, 1), step('R009', 1)],
    };
    const steps = await read(withSteps, 'run_steps.csv');
    const lines = steps.trim().split('\n');
    expect(lines[0]).toBe(
      'run,protocol_version,step,title,timed,planned_seconds,started_at,ended_at,seconds,device_offset_ms,note,synthetic',
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`${first.code},`);
    expect(lines[1]).toContain(',1,Dry mix,true,120,');
    expect(lines[1]).toContain(',125,30000,Small lumps,');
    expect(steps).not.toContain('R009');
    const values = await read(withSteps, 'step_values.csv');
    expect(values).toContain(`${first.code},`);
    expect(values).toContain(',2,cure_temperature,independent,');
    expect(values).toContain('2026-12-01T08:04:00.000Z');
    expect(await read(withSteps, 'README.md')).toContain('run_steps.csv');
    expect(await read(withSteps, 'data_dictionary.md')).toContain('## Steps and judgment calls');
  });

  it('sensor readings at each step: written with the instrument series, dropped with it or by redaction', async () => {
    const [first] = fixture.runs;
    if (!first) throw new Error('fixture has runs');
    const sensor = {
      runCode: first.code,
      step: 7,
      variableKey: 'cure_temperature',
      unit: '°C',
      readings: 12,
      min: '24.5',
      max: '26.1',
      mean: '25.2',
      atEnd: '26',
      secondsFromEnd: '0.4',
    };
    const withSensors: ReleaseSnapshotV2 = {
      ...fixture,
      stepSensors: [sensor, { ...sensor, runCode: 'R009' }],
    };
    const csv = await read(withSensors, 'step_sensors.csv');
    expect(csv.trim().split('\n')).toHaveLength(2);
    expect(csv).toContain(`${first.code},7,cure_temperature,°C,12,24.5,26.1,25.2,26,0.4,`);
    expect(await read(withSensors, 'README.md')).toContain('step_sensors.csv');
    const lean = await buildReleaseV2({
      ...withSensors,
      release: { ...withSensors.release, leftOut: ['instrument_series'] },
    });
    expect(lean.files.some((f) => f.path === 'step_sensors.csv')).toBe(false);
    const redacted = applyRedactions(withSensors, [
      {
        target: 'variable',
        key: 'cure_temperature',
        action: 'code',
        reason: 'Confidential setting',
      },
    ]);
    expect(redacted.stepSensors).toEqual([]);
  });

  it('lists the machines scanned onto each included run, without names or serials (ADR 0009)', async () => {
    const [first] = fixture.runs;
    if (!first) throw new Error('fixture has runs');
    const kit = {
      runCode: first.code,
      equipmentType: 'Temperature logger',
      model: 'TL-20',
      owner: 'tenkara' as const,
      calibrated: true,
      scanMethod: 'camera' as const,
      attachedAt: '2026-12-18T01:00:00.000Z',
    };
    const withKit: ReleaseSnapshotV2 = {
      ...fixture,
      runEquipment: [kit, { ...kit, runCode: 'R009' }],
    };
    const csv = await read(withKit, 'run_equipment.csv');
    expect(csv.trim().split('\n')).toHaveLength(2);
    expect(csv).toContain(
      `${first.code},Temperature logger,TL-20,tenkara,true,camera,2026-12-18T01:00:00.000Z,`,
    );
    expect(await read(withKit, 'README.md')).toContain('run_equipment.csv');
    const a = await buildReleaseV2(fixture);
    const b = await buildReleaseV2({ ...fixture, runEquipment: [] });
    expect(b.manifestSha256).toBe(a.manifestSha256);
  });

  it('without steps nothing changes: same manifest as before steps existed (QA-036)', async () => {
    const a = await buildReleaseV2(fixture);
    const b = await buildReleaseV2({ ...fixture, steps: [] });
    expect(b.manifestSha256).toBe(a.manifestSha256);
    expect(b.files.some((f) => f.path === 'run_steps.csv' || f.path === 'step_values.csv')).toBe(
      false,
    );
  });

  it('without charges nothing changes: same files, same manifest as before batch sheets (QA-036)', async () => {
    const a = await buildReleaseV2(fixture);
    const b = await buildReleaseV2({ ...fixture, batch: { recipes: [], charges: [] } });
    expect(b.manifestSha256).toBe(a.manifestSha256);
    expect(b.files.some((f) => f.path.startsWith('batch_'))).toBe(false);
  });

  it('evaluation scores: a locked prediction is scored per condition against later verified runs', async () => {
    const prediction = {
      provider: 'synthetic',
      modelId: 'synthetic-test-model',
      predictedAt: '2026-11-30T00:00:00.000Z',
      prompt: 'Will it blister?',
      systemInstructions: '',
      config: {},
      response: 'C1 fails',
      predictions: { C1: { outcome: 'failed' } },
      confidence: null,
      rubricVersion: 'demo-1',
      lockedAt: '2026-11-30T00:00:00.000Z',
      sha256: 'c'.repeat(64),
    };
    const scored = {
      ...fixture,
      release: { ...fixture.release, evaluationScores: true },
      predictions: [prediction],
    };
    const csv = await read(scored, 'evaluation_scores.csv');
    expect(csv.split('\n')[0]).toBe(
      'provider,model_id,prediction_sha256,rubric_version,condition,predicted_outcome,runs_scored,runs_matching,score,verified_outcomes,note,synthetic',
    );
    expect(csv).toMatch(/,C1,failed,\d+,\d+,1\.000,failed:\d+,,/);
    expect(await read(scored, 'README.md')).toContain('`evaluation_scores.csv`');

    // QA-038: a prediction locked after the runs were produced scores nothing.
    const late = {
      ...scored,
      predictions: [{ ...prediction, lockedAt: '2027-01-01T00:00:00.000Z' }],
    };
    expect(await read(late, 'evaluation_scores.csv')).toContain(
      'not scored: no verified run produced after the prediction was locked',
    );

    // A free-form prediction is listed, not scored.
    const free = {
      ...scored,
      predictions: [{ ...prediction, predictions: { C1: { blisters: true } } }],
    };
    expect(await read(free, 'evaluation_scores.csv')).toContain(
      'not scored: the prediction names no outcome',
    );

    // Older pinned inputs (no flag) and releases without the evaluation set get no score file.
    const paths = async (x: ReleaseSnapshotV2) =>
      (await buildReleaseV2(x)).files.map((f) => f.path);
    expect(await paths({ ...scored, release: fixture.release })).not.toContain(
      'evaluation_scores.csv',
    );
    expect(
      await paths({ ...scored, release: { ...scored.release, leftOut: ['evaluation_set'] } }),
    ).not.toContain('evaluation_scores.csv');
  });

  it('QA-056: building twice gives byte-identical files; no build time in any data file', async () => {
    const a = await buildReleaseV2(fixture);
    const b = await buildReleaseV2({
      ...fixture,
      runs: [...fixture.runs].reverse(),
      samples: [...fixture.samples].reverse(),
    });
    expect(b.manifestSha256).toBe(a.manifestSha256);
    const today = new Date().toISOString().slice(0, 10);
    for (const f of a.files) expect(new TextDecoder().decode(f.bytes)).not.toContain(today);
    expect(a.manifest.generator_version).toBe(RELEASE_GENERATOR_V2);
  });

  it('QA-062 / QA-055: the reference rebuild matches the committed checksums for both generator versions', async () => {
    // If a dependency upgrade changes any byte of output, these fail. A deliberate change to the
    // output needs a new generator version, never an edit of these values.
    expect((await buildReleaseV2(fixture)).manifestSha256).toBe(REFERENCE_V2);
    const v1: ReleaseSnapshot = {
      release: { version: '1.0', kind: 'commercial', rulesVersion: 'anonymise/v1' },
      program: fixture.program,
      protocol: protocol(1, '°C'),
      runs: fixture.runs.map(({ protocolVersion: _v, ...r }) => r),
      samples: fixture.samples.map(({ side: _s, included: _i, reason: _r, ...x }) => x),
      observations: fixture.observations,
      evidence: [],
      annotations: [],
      predictions: [],
    };
    expect((await buildRelease(v1)).manifestSha256).toBe(REFERENCE_V1);
  });
});

describe('release checks', () => {
  it('passes a clean release', async () => {
    const built = await buildReleaseV2(fixture);
    expect(
      checkRelease(fixture, built, ['Synthetic MFR-001', 'owner@mfr-001.example.test']).every(
        (c) => c.passed,
      ),
    ).toBe(true);
  });

  it('QA-049: a confidential identifier inside an instrument attachment blocks the release', async () => {
    const leaky = {
      ...fixture,
      attachments: [
        {
          runCode: 'R002',
          n: 1,
          bytes: new TextEncoder().encode('Logger owner: Acme Coatings Ltd\nTime,Temp\n'),
        },
      ],
    };
    const checks = checkRelease(leaky, await buildReleaseV2(leaky), ['Acme Coatings Ltd']);
    expect(checks.find((c) => c.check === 'identifiers')).toEqual({
      check: 'identifiers',
      passed: false,
      detail: 'attachments/R002-1.csv contains an identifier (Ac…)',
    });
  });

  it('QA-019: a photo that still carries metadata blocks the release', async () => {
    const exif = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      0x00,
      0x10,
      ...new TextEncoder().encode('Exif\0\0MM'),
      0,
      0,
      0,
      0,
      0,
      0,
      0xff,
      0xda,
    ]);
    const clean = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x04, 0, 0, 0xff, 0xda]);
    expect(jpegHasMetadata(exif)).toBe(true);
    expect(jpegHasMetadata(clean)).toBe(false);
    const withPhoto = {
      ...fixture,
      evidence: [
        {
          id: 'e1',
          sampleCode: 'FB-101-R002-S01',
          runCode: 'R002',
          dayOffset: 0,
          kind: 'photo',
          originalSha256: 'a'.repeat(64),
          extension: 'jpg',
          bytes: exif,
        },
      ],
    };
    const checks = checkRelease(withPhoto, await buildReleaseV2(withPhoto), []);
    expect(checks.find((c) => c.check === 'photo_metadata')?.passed).toBe(false);
  });

  it('QA-018: a value in the wrong unit for its protocol version fails the unit check', async () => {
    const wrong = { ...fixture, runs: [run('R002', 2, '°C', '25')] };
    const checks = checkRelease(wrong, await buildReleaseV2(wrong), []);
    expect(checks.find((c) => c.check === 'units')).toMatchObject({
      passed: false,
      detail: 'R002 cure_temperature: °C (protocol v2 uses °F)',
    });
  });
});

const REFERENCE_V2 = 'a2b1304163866bfa7b279ddf8f06e66d2150b64b23a197d9a65582dc937d7166';
const REFERENCE_V1 = '5b4d51879eb2468a177f735da81b7d9fd18ab3f8f0d3fb36ef750f963d9a3533';
