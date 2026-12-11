'use client';

import type { Database } from '@/lib/supabase/database.types';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { logProduction } from '@/lib/work/actions';

export interface ProductionVariable {
  readonly key: string;
  readonly name: string;
  readonly dataType: Database['public']['Enums']['variable_type'];
  readonly unit: string | null;
  readonly target: number | null;
  readonly tolerance: number | null;
  readonly expectedMin: number | null;
  readonly expectedMax: number | null;
  readonly hardMin: number | null;
  readonly hardMax: number | null;
  readonly choices: string[] | null;
}

/** Parse a number the way people type it (comma or point as the decimal mark). */
function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/**
 * Log production (spec: Operator experience > Logging a production run): the condition's targets
 * are shown read-only; the operator enters the actual beside each. A value outside tolerance or the
 * expected range needs a short note (QA-006, QA-007); impossible values are refused. The request id
 * stays the same across retries, so a double tap never logs twice.
 */
export function ProductionForm({
  runId,
  variables,
}: {
  runId: string;
  variables: ProductionVariable[];
}) {
  const t = useTranslations('Work.production');
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [producedAt, setProducedAt] = useState(() => {
    const d = new Date();
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function needsNote(v: ProductionVariable, n: number | null): 'deviation' | 'range' | null {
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

  function submit() {
    const nextErrors: Record<string, string> = {};
    const payload: Record<string, { value: number | string | boolean; note?: string }> = {};
    for (const v of variables) {
      const raw = values[v.key] ?? '';
      const note = (notes[v.key] ?? '').trim();
      if (v.dataType === 'number' || v.dataType === 'integer') {
        const n = parseNumber(raw);
        if (n === null || (v.dataType === 'integer' && !Number.isInteger(n))) {
          nextErrors[v.key] = t('enterNumber');
          continue;
        }
        if ((v.hardMin !== null && n < v.hardMin) || (v.hardMax !== null && n > v.hardMax)) {
          nextErrors[v.key] = t('impossible');
          continue;
        }
        if (needsNote(v, n) && !note) {
          nextErrors[v.key] = t('noteRequired');
          continue;
        }
        payload[v.key] = note ? { value: n, note } : { value: n };
      } else if (v.dataType === 'boolean') {
        if (raw !== 'true' && raw !== 'false') nextErrors[v.key] = t('choose');
        else payload[v.key] = { value: raw === 'true' };
      } else {
        if (!raw) nextErrors[v.key] = t('choose');
        else payload[v.key] = { value: raw };
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    start(async () => {
      const r = await logProduction({
        runId,
        requestId,
        producedAt: new Date(producedAt).toISOString(),
        values: payload,
      });
      if (r.ok) router.refresh();
      else setServerError(r.message);
    });
  }

  return (
    <form
      className="flex max-w-[720px] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <Field
        label={t('producedAt')}
        type="datetime-local"
        value={producedAt}
        onChange={(e) => setProducedAt(e.target.value)}
        required
      />
      {variables.map((v) => {
        const n = parseNumber(values[v.key] ?? '');
        const why = v.dataType === 'number' || v.dataType === 'integer' ? needsNote(v, n) : null;
        if (v.dataType === 'single_choice' || v.dataType === 'boolean') {
          const options = v.dataType === 'boolean' ? ['true', 'false'] : (v.choices ?? []);
          return (
            <fieldset key={v.key} className="flex flex-col gap-1">
              <legend className="text-dense font-medium text-ink">{v.name}</legend>
              {options.map((o) => (
                <label key={o} className="flex min-h-11 items-center gap-3 text-body">
                  <input
                    type="radio"
                    name={v.key}
                    value={o}
                    checked={values[v.key] === o}
                    onChange={() => setValues({ ...values, [v.key]: o })}
                    className="size-5 accent-accent"
                  />
                  {v.dataType === 'boolean' ? t(o === 'true' ? 'yes' : 'no') : o}
                </label>
              ))}
              {errors[v.key] && <p className="text-dense text-bad">{errors[v.key]}</p>}
            </fieldset>
          );
        }
        return (
          <div key={v.key} className="flex flex-col gap-3">
            <Field
              label={t('actualOf', { name: v.name })}
              inputMode="decimal"
              autoComplete="off"
              unit={v.unit ?? undefined}
              target={
                v.target !== null
                  ? t('target', {
                      value: String(v.target),
                      unit: v.unit ?? '',
                      tolerance: v.tolerance !== null ? String(v.tolerance) : '',
                    })
                  : undefined
              }
              value={values[v.key] ?? ''}
              onChange={(e) => setValues({ ...values, [v.key]: e.target.value })}
              error={errors[v.key]}
            />
            {why && (
              <Field
                label={why === 'deviation' ? t('deviationNote') : t('rangeNote')}
                help={why === 'deviation' ? t('deviationHelp') : t('rangeHelp')}
                value={notes[v.key] ?? ''}
                onChange={(e) => setNotes({ ...notes, [v.key]: e.target.value })}
              />
            )}
          </div>
        );
      })}
      {serverError && (
        <p role="alert" className="text-dense text-bad">
          {serverError}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? t('sending') : t('submit')}
      </Button>
    </form>
  );
}
