'use client';

import { useTranslations } from 'next-intl';
import { Field } from '@/components/ui/field';

/**
 * One operator field for any typed variable (spec: Field types): number with unit (and allowed
 * alternative units, converted by the server), yes/no, single and multiple choice, text, date/time,
 * repeating table, with help text and an example, optional and conditional fields.
 * The server checks everything again; these checks only keep the form from sending what it
 * would refuse.
 */
export interface FormVariable {
  readonly key: string;
  readonly name: string;
  readonly dataType: string;
  readonly unit: string | null;
  readonly alternativeUnits: readonly string[];
  readonly target: number | null;
  readonly tolerance: number | null;
  readonly expectedMin: number | null;
  readonly expectedMax: number | null;
  readonly hardMin: number | null;
  readonly hardMax: number | null;
  readonly choices: readonly string[] | null;
  readonly config: {
    help?: string;
    example?: string;
    required?: boolean;
    /** The protocol requires the instrument a value was read from (M9). */
    requires_equipment?: boolean;
    show_if?: { key: string; equals: unknown };
    columns?: { key: string; label: string; type: string; required: boolean }[];
    total?: { column: string; equals: number; tolerance: number };
  };
}

export interface Draft {
  text?: string;
  list?: string[];
  rows?: Record<string, string>[];
  unit?: string;
  note?: string;
}

export type Entry = {
  value: number | boolean | string | string[] | Record<string, unknown>[];
  unit?: string;
  note?: string;
  /** The instrument the value was read from (M9). */
  equipment_id?: string;
};

export const TYPED = new Set([
  'number',
  'integer',
  'boolean',
  'single_choice',
  'multiple_choice',
  'text',
  'datetime',
  'table',
]);

export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** Is a conditional field shown, given the other answers? */
export function applies(v: FormVariable, drafts: Record<string, Draft>): boolean {
  const rule = v.config.show_if;
  if (!rule) return true;
  const other = drafts[rule.key]?.text ?? '';
  if (typeof rule.equals === 'boolean') return other === String(rule.equals);
  if (typeof rule.equals === 'number') return parseNumber(other) === rule.equals;
  return other === String(rule.equals);
}

/** Why a value needs a note: outside tolerance (deviation) or the expected range. */
export function noteReason(v: FormVariable, d: Draft | undefined): 'deviation' | 'range' | null {
  if (v.dataType !== 'number' && v.dataType !== 'integer') return null;
  if (d?.unit && d.unit !== v.unit) return null; // the server converts; it asks for the note if needed
  const n = parseNumber(d?.text ?? '');
  if (n === null) return null;
  if (v.target !== null && v.tolerance !== null && Math.abs(n - v.target) > v.tolerance)
    return 'deviation';
  if (
    (v.expectedMin !== null && n < v.expectedMin) ||
    (v.expectedMax !== null && n > v.expectedMax)
  )
    return 'range';
  return null;
}

type T = ReturnType<typeof useTranslations<'Work.fields'>>;

/** Turn a draft into the server's entry, or an error message; `skip` for optional/hidden fields. */
export function toEntry(
  v: FormVariable,
  d: Draft | undefined,
  drafts: Record<string, Draft>,
  t: T,
): { entry?: Entry; error?: string; skip?: true } {
  if (!TYPED.has(v.dataType) || !applies(v, drafts)) return { skip: true };
  const optional = v.config.required === false;
  const note = d?.note?.trim();
  const empty = !d || ((d.text ?? '').trim() === '' && !d.list?.length && !d.rows?.length);
  if (empty) return optional ? { skip: true } : { error: t('required') };
  switch (v.dataType) {
    case 'number':
    case 'integer': {
      const n = parseNumber(d.text ?? '');
      if (n === null) return { error: t('enterNumber') };
      if (v.dataType === 'integer' && !Number.isInteger(n)) return { error: t('wholeNumber') };
      const converted = d.unit && d.unit !== v.unit;
      if (
        !converted &&
        ((v.hardMin !== null && n < v.hardMin) || (v.hardMax !== null && n > v.hardMax))
      )
        return { error: t('impossible') };
      if (noteReason(v, d) && !note) return { error: t('noteRequired') };
      return {
        entry: { value: n, ...(converted ? { unit: d.unit } : {}), ...(note ? { note } : {}) },
      };
    }
    case 'boolean':
      return { entry: { value: d.text === 'true' } };
    case 'multiple_choice':
      return { entry: { value: d.list ?? [] } };
    case 'datetime': {
      const when = new Date(d.text ?? '');
      return Number.isNaN(when.getTime())
        ? { error: t('enterDate') }
        : { entry: { value: when.toISOString() } };
    }
    case 'table': {
      const cols = v.config.columns ?? [];
      const rows = (d.rows ?? []).filter((r) => Object.values(r).some((x) => x.trim() !== ''));
      if (rows.length === 0) return optional ? { skip: true } : { error: t('addRow') };
      const out: Record<string, unknown>[] = [];
      for (const r of rows) {
        const row: Record<string, unknown> = {};
        for (const c of cols) {
          const raw = (r[c.key] ?? '').trim();
          if (raw === '') {
            if (c.required) return { error: t('cellRequired', { column: c.label }) };
            continue;
          }
          if (c.type === 'number') {
            const n = parseNumber(raw);
            if (n === null) return { error: t('cellNumber', { column: c.label }) };
            row[c.key] = n;
          } else row[c.key] = raw;
        }
        out.push(row);
      }
      const total = v.config.total;
      if (total) {
        const sum = out.reduce(
          (s, r) => s + (typeof r[total.column] === 'number' ? (r[total.column] as number) : 0),
          0,
        );
        if (Math.abs(sum - total.equals) > (total.tolerance ?? 0))
          return {
            error: t('total', {
              column: total.column,
              equals: total.equals,
              sum: Math.round(sum * 1000) / 1000,
            }),
          };
      }
      return { entry: { value: out } };
    }
    default:
      return { entry: { value: (d.text ?? '').trim() } };
  }
}

export function FieldInput({
  v,
  draft,
  onChange,
  error,
}: {
  v: FormVariable;
  draft: Draft | undefined;
  onChange: (d: Draft) => void;
  error?: string | undefined;
}) {
  const t = useTranslations('Work.fields');
  const d = draft ?? {};
  const help = [
    v.config.help,
    v.config.example ? t('example', { example: v.config.example }) : null,
    v.config.required === false ? t('optional') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const errorLine = error ? <p className="text-dense text-bad">{error}</p> : null;

  if (v.dataType === 'boolean' || v.dataType === 'single_choice') {
    const options = v.dataType === 'boolean' ? ['true', 'false'] : [...(v.choices ?? [])];
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="text-dense font-medium text-ink">{v.name}</legend>
        {options.map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="radio"
              name={v.key}
              checked={d.text === o}
              onChange={() => onChange({ ...d, text: o })}
              className="size-5 accent-accent"
            />
            {v.dataType === 'boolean' ? t(o === 'true' ? 'yes' : 'no') : o}
          </label>
        ))}
        {help && <p className="text-dense text-ink-muted">{help}</p>}
        {errorLine}
      </fieldset>
    );
  }
  if (v.dataType === 'multiple_choice') {
    const chosen = new Set(d.list ?? []);
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="text-dense font-medium text-ink">{v.name}</legend>
        {(v.choices ?? []).map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="checkbox"
              checked={chosen.has(o)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(o);
                else next.delete(o);
                onChange({ ...d, list: [...next] });
              }}
              className="size-5 accent-accent"
            />
            {o}
          </label>
        ))}
        {help && <p className="text-dense text-ink-muted">{help}</p>}
        {errorLine}
      </fieldset>
    );
  }
  if (v.dataType === 'table') {
    const cols = v.config.columns ?? [];
    const rows = d.rows?.length ? d.rows : [{}];
    return (
      <fieldset className="flex flex-col gap-2">
        <legend className="text-dense font-medium text-ink">{v.name}</legend>
        {rows.map((r, i) => (
          <div
            key={i}
            className="grid gap-2 rounded-sm border border-rule p-2"
            style={{ gridTemplateColumns: `repeat(${Math.max(cols.length, 1)}, minmax(0, 1fr))` }}
          >
            {cols.map((c) => (
              <label key={c.key} className="flex flex-col gap-1 text-dense">
                {t('cell', { column: c.label, row: i + 1 })}
                <input
                  className="h-12 rounded-sm border border-rule-strong bg-surface px-2 text-body"
                  inputMode={c.type === 'number' ? 'decimal' : 'text'}
                  value={r[c.key] ?? ''}
                  onChange={(e) => {
                    const next = rows.map((x, j) =>
                      j === i ? { ...x, [c.key]: e.target.value } : x,
                    );
                    onChange({ ...d, rows: next });
                  }}
                />
              </label>
            ))}
          </div>
        ))}
        <button
          type="button"
          className="h-11 self-start rounded-sm border border-rule-strong bg-surface px-4 text-dense"
          onClick={() => onChange({ ...d, rows: [...rows, {}] })}
        >
          {t('addRowButton')}
        </button>
        {v.config.total && (
          <p className="text-dense text-ink-muted">
            {t('mustTotal', { column: v.config.total.column, equals: v.config.total.equals })}
          </p>
        )}
        {help && <p className="text-dense text-ink-muted">{help}</p>}
        {errorLine}
      </fieldset>
    );
  }
  const numberLike = v.dataType === 'number' || v.dataType === 'integer';
  const why = noteReason(v, d);
  const units = numberLike && v.unit ? [v.unit, ...v.alternativeUnits] : [];
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={v.name}
        type={v.dataType === 'datetime' ? 'datetime-local' : 'text'}
        inputMode={numberLike ? (v.dataType === 'integer' ? 'numeric' : 'decimal') : undefined}
        autoComplete="off"
        unit={units.length <= 1 ? (v.unit ?? undefined) : undefined}
        target={
          v.target !== null && numberLike
            ? t('target', {
                value: String(v.target),
                unit: v.unit ?? '',
                tolerance: v.tolerance !== null ? ` (± ${v.tolerance})` : '',
              })
            : undefined
        }
        help={
          [
            help,
            numberLike && v.expectedMin !== null && v.expectedMax !== null
              ? t('expected', { min: String(v.expectedMin), max: String(v.expectedMax) })
              : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined
        }
        value={d.text ?? ''}
        onChange={(e) => onChange({ ...d, text: e.target.value })}
        error={error}
      />
      {units.length > 1 && (
        <label className="flex items-center gap-2 text-dense">
          {t('unit')}
          <select
            className="h-11 rounded-sm border border-rule-strong bg-surface px-2 text-body"
            value={d.unit ?? v.unit ?? ''}
            onChange={(e) => onChange({ ...d, unit: e.target.value })}
          >
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          {d.unit && d.unit !== v.unit && (
            <span className="text-ink-muted">{t('converted', { unit: v.unit ?? '' })}</span>
          )}
        </label>
      )}
      {why && (
        <Field
          label={why === 'deviation' ? t('deviationNote') : t('rangeNote')}
          help={why === 'deviation' ? t('deviationHelp') : t('rangeHelp')}
          value={d.note ?? ''}
          onChange={(e) => onChange({ ...d, note: e.target.value })}
        />
      )}
    </div>
  );
}
