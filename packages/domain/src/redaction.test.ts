import { describe, expect, it } from 'vitest';
import { applyRedactions, type Redaction } from './redaction.js';
import { buildReleaseV2, checkRelease, type ReleaseSnapshotV2 } from './release-v2.js';
import { fixture } from './release-v2.test.js';

/**
 * Redactions at the data rights review (spec: Dataset Studio, data rights review: "The reviewer can
 * require fields to be redacted or replaced with codes"). SYNTHETIC fixture data only.
 */
const all = async (s: ReleaseSnapshotV2) => {
  const built = await buildReleaseV2(s);
  return {
    built,
    text: (path: string) =>
      new TextDecoder().decode(built.files.find((f) => f.path === path)?.bytes),
    everything: built.files
      .filter((f) => !f.path.startsWith('evidence/'))
      .map((f) => new TextDecoder().decode(f.bytes))
      .join('\n'),
  };
};

const remove: Redaction = {
  target: 'variable',
  key: 'cure_temperature',
  action: 'remove',
  reason: 'Proprietary cure profile',
};
const code: Redaction = {
  ...remove,
  action: 'code',
  reason: 'Exact temperatures are confidential',
};

describe('applyRedactions', () => {
  it('without redactions the input and the release are unchanged (QA-036)', async () => {
    expect(applyRedactions(fixture, [])).toBe(fixture);
  });

  it('a removed field disappears from every file, with the attachments that could carry it', async () => {
    const r = await all(applyRedactions(fixture, [remove]));
    expect(r.everything).not.toContain('cure_temperature');
    expect(r.everything).not.toContain('Time,Temp');
    expect(r.built.files.some((f) => f.path.startsWith('attachments/'))).toBe(false);
    const report = r.text('quality_report.md');
    expect(report).toContain('## Redacted at the data rights review');
    expect(report).toContain('| A field | removed | Proprietary cure profile |');
    expect(report).toContain('Raw instrument attachments are left out');
    // The rest of the data is still there.
    expect(r.text('observations.csv')).toContain('blistering');
  });

  it('a coded field keeps its column with stable codes and no unit, range or series', async () => {
    const r = await all(applyRedactions(fixture, [code]));
    const experiments = r.text('experiments.csv');
    expect(experiments).toContain('CURE_TEMPERATURE-1');
    expect(experiments).toContain('CURE_TEMPERATURE-2');
    expect(experiments).not.toMatch(/,77,|,77$|°F/m);
    expect(r.text('data_dictionary.md')).toMatch(/cure_temperature.*\| coded \|/);
    expect(r.everything).not.toContain('°F');
    expect(r.text('quality_report.md')).toContain(
      '| Field `cure_temperature` | replaced with codes | Exact temperatures are confidential |',
    );
    // Codes follow the sorted hidden values, whatever order the redactions came in.
    const again = applyRedactions(fixture, [code]);
    expect((await buildReleaseV2(again)).manifestSha256).toBe(r.built.manifestSha256);
  });

  it('an ingredient is removed or coded in recipes and batch sheets, lots included', async () => {
    const charge = (runCode: string, key: string, lot: string) => ({
      runCode,
      ingredientKey: key,
      unit: 'kg',
      formulaQuantity: '12',
      quantity: '12',
      outsideTolerance: false,
      note: 'Supplier batch from Acme Chemicals',
      lot,
      lotSource: 'supplier' as const,
      receivedOn: '2026-12-01',
      certificateOfAnalysis: true,
      corrected: false,
    });
    const ing = (key: string, name: string) => ({
      key,
      name,
      unit: 'kg',
      quantity: '10',
      tolerancePct: null,
      specification: 'Grade 7 from Acme Chemicals',
      byCondition: {},
    });
    const withBatch: ReleaseSnapshotV2 = {
      ...fixture,
      batch: {
        recipes: [
          {
            version: 2,
            ingredients: [ing('resin', 'Resin'), ing('secret_additive', 'Secret additive X')],
            steps: [],
          },
        ],
        charges: [charge('R002', 'resin', 'RZ-001'), charge('R002', 'secret_additive', 'SA-77')],
      },
    };
    const coded = await all(
      applyRedactions(withBatch, [
        { target: 'ingredient', key: 'secret_additive', action: 'code', reason: 'Trade secret' },
      ]),
    );
    expect(coded.everything).not.toContain('secret_additive');
    expect(coded.everything).not.toContain('Secret additive X');
    expect(coded.everything).not.toContain('SA-77');
    expect(coded.text('batch_sheets.csv')).toContain('ING-1');
    expect(coded.text('batch_sheets.csv')).toContain('LOT-1');
    expect(coded.text('batch_sheets.csv')).toContain('RZ-001');
    expect(coded.text('quality_report.md')).toContain(
      '| An ingredient | replaced with codes | Trade secret |',
    );

    const removed = await all(
      applyRedactions(withBatch, [
        { target: 'ingredient', key: 'secret_additive', action: 'remove', reason: 'Trade secret' },
      ]),
    );
    expect(removed.everything).not.toContain('secret_additive');
    expect(removed.everything).not.toContain('SA-77');
    expect(removed.text('batch_sheets.csv')).toContain('resin');
    // An ingredient redaction alone keeps the instrument attachments.
    expect(removed.built.files.some((f) => f.path.startsWith('attachments/'))).toBe(true);
  });

  it('a redacted release passes the automatic checks, and building twice is identical (QA-056)', async () => {
    const s = applyRedactions(fixture, [code]);
    const a = await buildReleaseV2(s);
    const b = await buildReleaseV2(s);
    expect(b.manifestSha256).toBe(a.manifestSha256);
    expect(checkRelease(s, a, ['Synthetic MFR-001']).every((c) => c.passed)).toBe(true);
  });
});
