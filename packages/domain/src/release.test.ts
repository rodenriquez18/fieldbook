import { describe, expect, it } from 'vitest';
import { buildRelease, sha256Hex, stableJson, toCsv, type ReleaseSnapshot } from './release.js';

const photo = new Uint8Array([1, 2, 3, 4]);
const snapshot: ReleaseSnapshot = {
  release: { version: '1.0', kind: 'synthetic_demo', rulesVersion: 'anonymise/v1' },
  program: { code: '000', name: 'Coating durability', type: 'synthetic' },
  protocol: {
    version: 1,
    acceptanceCriteria: 'No blistering',
    safetyStop: 'Fumes',
    photoProtocol: 'Card in frame',
    variables: [
      {
        key: 'cure_temperature',
        name: 'Cure temperature',
        role: 'independent',
        dataType: 'number',
        unit: '°C',
        stage: 'production',
        method: 'Thermometer',
        target: null,
        tolerance: '2',
        levels: ['25', '60'],
        choices: null,
        expectedMin: '15',
        expectedMax: '80',
      },
      {
        key: 'blistering',
        name: 'Blistering',
        role: 'dependent',
        dataType: 'boolean',
        unit: null,
        stage: 'observation',
        method: 'Visual',
        target: null,
        tolerance: null,
        levels: null,
        choices: null,
        expectedMin: null,
        expectedMax: null,
      },
    ],
    conditions: [
      {
        code: 'C2',
        label: '25 °C, 90 % RH',
        isControl: false,
        targets: { cure_temperature: 25 },
        replicates: 2,
      },
    ],
    sampleGroups: [{ name: 'Panel', samplesPerRun: 1, container: 'Steel', storage: '90 % RH' }],
    observationTemplates: [
      {
        dayOffset: 0,
        windowDays: 1,
        lateLimitDays: 2,
        variableKeys: ['blistering'],
        photoRequired: true,
      },
    ],
  },
  runs: [
    {
      code: 'R002',
      conditionCode: 'C1',
      manufacturerCode: null,
      included: false,
      reason: 'not verified yet',
      sourceRevision: 1,
      qualityStatus: 'draft',
      outcome: null,
      expertStatus: 'not_required',
      producedAt: null,
      measurements: [],
      flagCount: 0,
    },
    {
      code: 'R001',
      conditionCode: 'C2',
      manufacturerCode: 'MFR-001',
      included: true,
      reason: 'verified',
      sourceRevision: 9,
      qualityStatus: 'verified',
      outcome: 'failed',
      expertStatus: 'verified',
      producedAt: '2026-12-01T02:00:00.000Z',
      measurements: [
        {
          variableKey: 'cure_temperature',
          target: '25',
          value: '26',
          unit: '°C',
          note: 'oven, "hot"',
          outsideTolerance: false,
          outOfExpectedRange: false,
        },
      ],
      flagCount: 1,
    },
  ],
  samples: [
    {
      code: 'FB-000-R001-S01',
      runCode: 'R001',
      group: 'Panel',
      storageCondition: '90 % RH',
      status: 'active',
    },
  ],
  observations: [
    {
      sampleCode: 'FB-000-R001-S01',
      runCode: 'R001',
      kind: 'scheduled',
      dayOffset: 7,
      actualDayOffset: '7.000',
      late: false,
      submittedAt: '2026-12-08T02:00:00.000Z',
      status: 'verified',
      values: [
        { variableKey: 'blistering', value: true, unit: null, note: '', outOfExpectedRange: false },
      ],
    },
    {
      sampleCode: 'FB-000-R001-S01',
      runCode: 'R001',
      kind: 'scheduled',
      dayOffset: 0,
      actualDayOffset: '0.010',
      late: false,
      submittedAt: '2026-12-01T02:15:00.000Z',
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
  evidence: [
    {
      id: 'e1',
      sampleCode: 'FB-000-R001-S01',
      runCode: 'R001',
      dayOffset: 7,
      kind: 'photo',
      originalSha256: 'a'.repeat(64),
      extension: 'jpg',
      bytes: photo,
    },
  ],
  annotations: [
    {
      runCode: 'R001',
      level: 'observed_fact',
      statement: 'Blistering at day 7',
      confidence: 'high',
      evidenceIds: ['e1'],
      alternatives: '',
      limitations: '',
    },
  ],
  predictions: [
    {
      provider: 'synthetic',
      modelId: 'synthetic-demo-model',
      predictedAt: '2026-11-30T00:00:00.000Z',
      prompt: 'Blister?',
      systemInstructions: '',
      config: {},
      response: 'No',
      predictions: { C2: { no_blistering_day_30: true } },
      confidence: '0.8',
      rubricVersion: 'demo-1',
      lockedAt: '2026-11-30T00:00:00.000Z',
      sha256: 'b'.repeat(64),
    },
  ],
};

const decode = (b: Uint8Array) => new TextDecoder().decode(b);
const file = (built: Awaited<ReturnType<typeof buildRelease>>, path: string) =>
  decode(built.files.find((f) => f.path === path)?.bytes ?? new Uint8Array());

describe('buildRelease', () => {
  it('QA-056: two builds give byte-identical files and the same manifest checksum', async () => {
    const a = await buildRelease(snapshot);
    const b = await buildRelease({ ...snapshot, runs: snapshot.runs.map((r) => ({ ...r })) });
    expect(b.manifestSha256).toBe(a.manifestSha256);
    expect(b.files.map((f) => decode(f.bytes))).toEqual(a.files.map((f) => decode(f.bytes)));
  });

  it('QA-036: input order does not change the output', async () => {
    const shuffled = {
      ...snapshot,
      runs: [...snapshot.runs].reverse(),
      observations: [...snapshot.observations].reverse(),
    };
    expect((await buildRelease(shuffled)).manifestSha256).toBe(
      (await buildRelease(snapshot)).manifestSha256,
    );
  });

  it('lists every data file in the manifest with its SHA-256, in path order', async () => {
    const built = await buildRelease(snapshot);
    const paths = built.manifest.files.map((f) => f.path);
    expect(paths).toEqual([
      'README.md',
      'data_dictionary.md',
      'evidence/FB-000-R001-S01-day07-1.jpg',
      'experiments.csv',
      'expert_annotations.csv',
      'model_predictions.json',
      'observations.csv',
      'protocol.json',
      'quality_report.md',
      'samples.csv',
    ]);
    const evidence = built.manifest.files.find((f) => f.path.startsWith('evidence/'));
    expect(evidence?.sha256).toBe(await sha256Hex(photo));
    expect(built.files.at(-1)?.path).toBe('manifest.json');
  });

  it('QA-005: includes the failed but verified run, and lists the unverified one only in the quality report', async () => {
    const built = await buildRelease(snapshot);
    expect(file(built, 'experiments.csv')).toContain(
      'R001,C2,MFR-001,2026-12-01T02:00:00.000Z,failed,verified',
    );
    expect(file(built, 'experiments.csv')).not.toContain('R002');
    expect(file(built, 'quality_report.md')).toContain('| R002 | no | not verified yet |');
  });

  it('labels synthetic data in every file a buyer might open alone', async () => {
    const built = await buildRelease(snapshot);
    for (const p of ['README.md', 'data_dictionary.md', 'quality_report.md'])
      expect(file(built, p)).toContain('SYNTHETIC');
    expect(file(built, 'samples.csv')).toContain(',true\n');
    expect(JSON.parse(file(built, 'protocol.json')).synthetic).toBe(true);
  });

  it('names identical photos separately (duplicates are flagged, never merged)', async () => {
    const [first] = snapshot.evidence;
    if (!first) throw new Error('fixture has evidence');
    const twin = { ...first, id: 'e2', dayOffset: 14 };
    const built = await buildRelease({ ...snapshot, evidence: [...snapshot.evidence, twin] });
    const paths = built.manifest.files.map((f) => f.path).filter((p) => p.startsWith('evidence/'));
    expect(paths).toEqual([
      'evidence/FB-000-R001-S01-day07-1.jpg',
      'evidence/FB-000-R001-S01-day14-1.jpg',
    ]);
  });

  it('contains no build time', async () => {
    const built = await buildRelease(snapshot);
    const year = String(new Date().getUTCFullYear() + 1);
    for (const f of built.files) expect(decode(f.bytes)).not.toContain(year);
  });

  it('orders observations by sample then day and exports the annotation level with its evidence file', async () => {
    const built = await buildRelease(snapshot);
    const rows = file(built, 'observations.csv').trim().split('\n');
    expect(rows[1]).toContain(',scheduled,0,');
    expect(rows[2]).toContain(',scheduled,7,');
    expect(file(built, 'expert_annotations.csv')).toContain(
      'R001,observed_fact,Blistering at day 7,high,evidence/FB-000-R001-S01-day07-1.jpg',
    );
  });
});

describe('serialisation', () => {
  it('quotes CSV cells only when needed, with LF endings', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          ['x, y', 'say "hi"'],
          [null, 2],
        ],
      ),
    ).toBe('a,b\n"x, y","say ""hi"""\n,2\n');
  });
  it('sorts JSON keys at every depth', () => {
    expect(stableJson({ b: 1, a: { d: 1, c: 2 } })).toBe(
      '{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}\n',
    );
  });
});
