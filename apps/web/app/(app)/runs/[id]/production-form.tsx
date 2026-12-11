'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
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

/**
 * Log production (spec: Operator experience > Logging a production run): the condition's targets
 * are shown read-only beside each actual; deviations and out-of-range values need a short note
 * (QA-006, QA-007); impossible values are refused. Every field type is supported. The request id
 * stays the same across retries, so a double tap never logs twice. `preview` renders the form
 * exactly as an operator sees it, without submitting (designer preview).
 */
export function ProductionForm({
  runId,
  variables,
  preview = false,
}: {
  runId: string;
  variables: ProductionVariable[];
  preview?: boolean;
}) {
  const t = useTranslations('Work.production');
  const f = useTranslations('Work.fields');
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [producedAt, setProducedAt] = useState(() => {
    const d = new Date();
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    const nextErrors: Record<string, string> = {};
    const payload: Record<string, Entry> = {};
    for (const v of variables) {
      const r = toEntry(v, drafts[v.key], drafts, f);
      if (r.error) nextErrors[v.key] = r.error;
      else if (r.entry) payload[v.key] = r.entry;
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
        if (!preview) submit();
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
      {variables
        .filter((v) => applies(v, drafts))
        .map((v) => (
          <FieldInput
            key={v.key}
            v={
              v.dataType === 'number' || v.dataType === 'integer'
                ? { ...v, name: t('actualOf', { name: v.name }) }
                : v
            }
            draft={drafts[v.key]}
            onChange={(d) => setDrafts({ ...drafts, [v.key]: d })}
            error={errors[v.key]}
          />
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
