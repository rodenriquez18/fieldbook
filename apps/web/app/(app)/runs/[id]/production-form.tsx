'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useDraft } from '@/lib/work/drafts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  applies,
  FieldInput,
  toEntry,
  type Draft,
  type Entry,
  type FormVariable,
} from '@/components/work/field-input';
import { logProduction } from '@/lib/work/actions';

export type ProductionVariable = FormVariable;

/** An instrument from the company's equipment register, offered for numeric values (M9). */
export interface Instrument {
  readonly id: string;
  readonly name: string;
  readonly calibrated: boolean;
}

const numeric = (v: FormVariable) => v.dataType === 'number' || v.dataType === 'integer';

/**
 * Log production (spec: Operator experience > Logging a production run): the condition's targets
 * are shown read-only beside each actual; deviations and out-of-range values need a short note
 * (QA-006, QA-007); impossible values are refused. Every field type is supported. The request id
 * stays the same across retries, so a double tap never logs twice. `preview` renders the form
 * exactly as an operator sees it, without submitting (designer preview). Numeric values can name
 * the instrument they were read from; one whose calibration has expired is accepted and flagged.
 */
export function ProductionForm({
  runId,
  variables,
  instruments = [],
  preview = false,
  userId,
}: {
  runId: string;
  variables: ProductionVariable[];
  instruments?: readonly Instrument[];
  preview?: boolean;
  /** The signed-in user, for the draft saved on this device (none in the designer's preview). */
  userId?: string;
}) {
  const t = useTranslations('Work.production');
  const f = useTranslations('Work.fields');
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [used, setUsed] = useState<Record<string, string>>({});
  const [producedAt, setProducedAt] = useState(() => {
    const d = new Date();
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // EC-01: the draft saves itself every few seconds and comes back if the form is reopened.
  const draft = useDraft(
    preview ? null : userId,
    `production:${runId}`,
    { producedAt, drafts, used },
    (d) => {
      setProducedAt(d.producedAt);
      setDrafts(d.drafts);
      setUsed(d.used);
    },
  );

  function submit() {
    const nextErrors: Record<string, string> = {};
    const payload: Record<string, Entry> = {};
    for (const v of variables) {
      const r = toEntry(v, drafts[v.key], drafts, f);
      if (r.error) nextErrors[v.key] = r.error;
      else if (r.entry) {
        const instrument = used[v.key];
        if (numeric(v) && v.config.requires_equipment && !instrument)
          nextErrors[v.key] = t('instrumentRequired');
        else payload[v.key] = instrument ? { ...r.entry, equipment_id: instrument } : r.entry;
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
      if (r.ok) {
        await draft.clear();
        router.refresh();
      } else setServerError(r.message);
    });
  }

  return (
    <form
      className="flex max-w-[720px] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview) submit();
      }}
      noValidate
    >
      {draft.restoredAt && (
        <p role="status" className="text-dense text-ink-muted">
          {t('draftRestored')}
        </p>
      )}
      <Field
        label={t('producedAt')}
        type="datetime-local"
        value={producedAt}
        onChange={(e) => setProducedAt(e.target.value)}
        required
      />
      {variables
        .filter((v) => applies(v, drafts))
        .map((v) => (
          <div key={v.key} className="flex flex-col gap-2">
            <FieldInput
              v={numeric(v) ? { ...v, name: t('actualOf', { name: v.name }) } : v}
              draft={drafts[v.key]}
              onChange={(d) => setDrafts({ ...drafts, [v.key]: d })}
              error={errors[v.key]}
            />
            {numeric(v) && (instruments.length > 0 || v.config.requires_equipment) && (
              <div className="flex flex-col gap-1">
                <label htmlFor={`instrument-${v.key}`} className="text-dense font-medium">
                  {t('instrumentFor', { name: v.name })}
                </label>
                <select
                  id={`instrument-${v.key}`}
                  className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
                  value={used[v.key] ?? ''}
                  onChange={(e) => setUsed({ ...used, [v.key]: e.target.value })}
                >
                  <option value="">
                    {v.config.requires_equipment ? t('instrumentChoose') : t('instrumentNone')}
                  </option>
                  {instruments.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.calibrated ? i.name : t('instrumentExpired', { name: i.name })}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ))}
      {serverError && (
        <p role="alert" className="text-dense text-bad">
          {serverError}
        </p>
      )}
      <Button type="submit" disabled={pending || preview}>
        {preview ? t('previewOnly') : pending ? t('sending') : t('submit')}
      </Button>
    </form>
  );
}
