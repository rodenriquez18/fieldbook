import type { Cell } from './release.js';
import type { ReleaseSnapshotV2 } from './release-v2.js';

/**
 * Redactions required at the data rights review (spec: Dataset Studio, "The reviewer can require
 * fields to be redacted or replaced with codes"). They are applied to the build input before the
 * generator runs, and the redacted input is what gets pinned, so a rebuild gives the same files
 * (QA-036). What was done, and why, is listed in the quality report (never the hidden values).
 *
 * - A variable removed disappears everywhere: protocol and data dictionary, targets, production and
 *   observation values, instrument series.
 * - A variable coded keeps its column, but every value (and target, choice and level) is replaced by
 *   a stable code (`<KEY>-1`, `<KEY>-2`…, in sorted order of the hidden values); its unit, method,
 *   expected range and tolerance are dropped, and its instrument series too (a series can't be coded).
 * - An ingredient removed disappears from recipes and batch sheets; coded, its key, name and
 *   specification become `ING-n`, and the lots charged become `LOT-n`.
 * - Any variable redaction drops the raw instrument attachments, which could still carry the values.
 */
export type RedactionTarget = 'variable' | 'ingredient';
export type RedactionAction = 'remove' | 'code';

export interface Redaction {
  readonly target: RedactionTarget;
  readonly key: string;
  readonly action: RedactionAction;
  readonly reason: string;
}

const cellText = (v: Cell | string | number): string =>
  v === null ? '' : typeof v === 'string' ? v : String(v);

/** Stable codes for a set of hidden values: sorted, then numbered. */
function codeBook(values: Iterable<string>, prefix: string): Map<string, string> {
  const distinct = [...new Set(values)].filter((v) => v !== '').sort();
  return new Map(distinct.map((v, i) => [v, `${prefix}-${i + 1}`]));
}

export function applyRedactions(
  s: ReleaseSnapshotV2,
  redactions: readonly Redaction[],
): ReleaseSnapshotV2 {
  if (redactions.length === 0) return s;
  const sorted = [...redactions].sort(
    (a, b) => a.target.localeCompare(b.target) || a.key.localeCompare(b.key),
  );
  const removeVar = new Set(
    sorted.filter((r) => r.target === 'variable' && r.action === 'remove').map((r) => r.key),
  );
  const codeVar = new Set(
    sorted.filter((r) => r.target === 'variable' && r.action === 'code').map((r) => r.key),
  );
  const removeIng = new Set(
    sorted.filter((r) => r.target === 'ingredient' && r.action === 'remove').map((r) => r.key),
  );
  const codeIng = new Set(
    sorted.filter((r) => r.target === 'ingredient' && r.action === 'code').map((r) => r.key),
  );

  // One code book per coded variable, over every value it takes anywhere in the input.
  const books = new Map<string, Map<string, string>>();
  for (const key of codeVar) {
    const seen: string[] = [];
    for (const p of s.protocols) {
      for (const v of p.variables)
        if (v.key === key) seen.push(...(v.choices ?? []), ...(v.levels ?? []), v.target ?? '');
      for (const c of p.conditions) if (key in c.targets) seen.push(cellText(c.targets[key] ?? ''));
    }
    for (const r of s.runs)
      for (const m of r.measurements)
        if (m.variableKey === key) seen.push(cellText(m.value), m.target ?? '');
    for (const o of s.observations)
      for (const v of o.values) if (v.variableKey === key) seen.push(cellText(v.value));
    books.set(key, codeBook(seen, key.toUpperCase()));
  }
  const code = (key: string, v: Cell | string | number | null): Cell => {
    if (v === null) return null;
    const t = cellText(v);
    return t === '' ? '' : (books.get(key)?.get(t) ?? '');
  };
  const codeOrNull = (key: string, v: string | null) => (v === null ? null : String(code(key, v)));

  const protocols = s.protocols.map((p) => ({
    ...p,
    variables: p.variables
      .filter((v) => !removeVar.has(v.key))
      .map((v) =>
        codeVar.has(v.key)
          ? {
              ...v,
              dataType: 'coded',
              unit: null,
              method: '',
              target: codeOrNull(v.key, v.target),
              tolerance: null,
              levels: v.levels ? v.levels.map((x) => String(code(v.key, x))) : null,
              choices: v.choices ? v.choices.map((x) => String(code(v.key, x))) : null,
              expectedMin: null,
              expectedMax: null,
            }
          : v,
      ),
    conditions: p.conditions.map((c) => ({
      ...c,
      targets: Object.fromEntries(
        Object.entries(c.targets)
          .filter(([k]) => !removeVar.has(k))
          .map(([k, v]) => [k, codeVar.has(k) ? String(code(k, v)) : v]),
      ),
    })),
    observationTemplates: p.observationTemplates.map((t) => ({
      ...t,
      variableKeys: t.variableKeys.filter((k) => !removeVar.has(k)),
    })),
  }));

  const runs = s.runs.map((r) => ({
    ...r,
    measurements: r.measurements
      .filter((m) => !removeVar.has(m.variableKey))
      .map((m) =>
        codeVar.has(m.variableKey)
          ? {
              ...m,
              value: code(m.variableKey, m.value),
              target: codeOrNull(m.variableKey, m.target),
              unit: null,
              note: '',
            }
          : m,
      ),
  }));
  const observations = s.observations.map((o) => ({
    ...o,
    values: o.values
      .filter((v) => !removeVar.has(v.variableKey))
      .map((v) =>
        codeVar.has(v.variableKey)
          ? { ...v, value: code(v.variableKey, v.value), unit: null, note: '' }
          : v,
      ),
  }));
  const instrumentSeries = s.instrumentSeries.filter(
    (x) => !removeVar.has(x.variableKey) && !codeVar.has(x.variableKey),
  );
  const attachments = removeVar.size + codeVar.size > 0 ? [] : s.attachments;
  // Readings at each step are part of the series: removed or coded fields drop them too.
  const stepSensors = s.stepSensors?.filter(
    (x) => !removeVar.has(x.variableKey) && !codeVar.has(x.variableKey),
  );

  let batch = s.batch;
  if (batch && removeIng.size + codeIng.size > 0) {
    const ingBook = codeBook(
      batch.recipes.flatMap((r) => r.ingredients.map((i) => i.key)).filter((k) => codeIng.has(k)),
      'ING',
    );
    const lotBook = codeBook(
      batch.charges.filter((c) => codeIng.has(c.ingredientKey)).map((c) => c.lot),
      'LOT',
    );
    batch = {
      recipes: batch.recipes.map((r) => ({
        ...r,
        ingredients: r.ingredients
          .filter((i) => !removeIng.has(i.key))
          .map((i) => {
            const c = ingBook.get(i.key);
            return c ? { ...i, key: c, name: c, specification: '' } : i;
          }),
      })),
      charges: batch.charges
        .filter((c) => !removeIng.has(c.ingredientKey))
        .map((c) => {
          const k = ingBook.get(c.ingredientKey);
          return k ? { ...c, ingredientKey: k, lot: lotBook.get(c.lot) ?? '', note: '' } : c;
        }),
    };
  }

  return {
    ...s,
    release: {
      ...s.release,
      redactions: sorted.map((r) => ({ ...r, reason: r.reason.trim() })),
    },
    protocols,
    runs,
    observations,
    instrumentSeries,
    attachments,
    ...(stepSensors ? { stepSensors } : {}),
    ...(batch ? { batch } : {}),
  };
}

/** The quality report's section on redactions: what was hidden and why, never the values. */
export function redactionReport(redactions: readonly Redaction[]): string[] {
  if (redactions.length === 0) return [];
  // A removed field's or ingredient's name can itself be confidential, so only a coded field (whose
  // column stays in the files) is named.
  const what = (r: Redaction) =>
    r.target === 'variable'
      ? r.action === 'code'
        ? `Field \`${r.key}\``
        : 'A field'
      : 'An ingredient';
  return [
    '## Redacted at the data rights review',
    '',
    '| What | Done | Why |',
    '| --- | --- | --- |',
    ...redactions.map(
      (r) =>
        `| ${what(r)} | ${r.action === 'remove' ? 'removed' : 'replaced with codes'} | ${r.reason.replace(/\|/g, '/').replace(/\s+/g, ' ')} |`,
    ),
    '',
    ...(redactions.some((r) => r.target === 'variable')
      ? [
          'Raw instrument attachments are left out of this release because fields were redacted.',
          '',
        ]
      : []),
  ];
}
