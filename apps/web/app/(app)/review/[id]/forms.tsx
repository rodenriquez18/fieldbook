'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { EXPERIMENT_OUTCOMES } from '@fieldbook/domain';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { addAnnotation, reviewRun } from '@/lib/work/actions';

const textarea = 'min-h-24 rounded-sm border border-rule-strong bg-surface p-3 text-body';

/**
 * Verified / Needs correction / Invalid. The decision names the revision on screen; if the record
 * changed or someone else decided first, the database refuses and says so (QA-015).
 */
export function DecisionForm({
  runId,
  revision,
  stage,
  proposed,
  fields = [],
}: {
  runId: string;
  revision: number;
  stage: 'data' | 'expert';
  proposed: string | null;
  /** Current values a reviewer can attach a correction instruction to (data review only). */
  fields?: { measurementId: string; label: string }[];
}) {
  const t = useTranslations('Work.review');
  const s = useTranslations('Status.outcome');
  const router = useRouter();
  const [decision, setDecision] = useState<'verified' | 'needs_correction' | 'invalid'>('verified');
  const [outcome, setOutcome] = useState(proposed ?? '');
  const [note, setNote] = useState('');
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex max-w-[720px] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await reviewRun({
            runId,
            revision,
            stage,
            decision,
            outcome: decision === 'verified' ? outcome || null : null,
            note,
            fields:
              decision === 'needs_correction'
                ? Object.entries(instructions)
                    .filter(([, v]) => v.trim())
                    .map(([measurementId, instruction]) => ({ measurementId, instruction }))
                : [],
          });
          if (r.ok) {
            setError(null);
            router.refresh();
          } else setError(r.message);
        });
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="text-dense font-medium">{t('decisionLabel')}</legend>
        {(['verified', 'needs_correction', 'invalid'] as const).map((d) => (
          <label key={d} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="radio"
              name={`decision-${stage}`}
              checked={decision === d}
              onChange={() => setDecision(d)}
              className="size-5 accent-accent"
            />
            {t(`decision.${d}`)}
          </label>
        ))}
      </fieldset>
      {decision === 'verified' && (
        <label className="flex flex-col gap-1 text-dense font-medium">
          {t(stage === 'data' ? 'confirmOutcome' : 'expertOutcome')}
          <select
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
          >
            <option value="">{t('chooseOutcome')}</option>
            {EXPERIMENT_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {s(o)}
              </option>
            ))}
          </select>
          <span className="font-normal text-ink-muted">{t('outcomeNeverPay')}</span>
        </label>
      )}
      <label className="flex flex-col gap-1 text-dense font-medium">
        {decision === 'verified' ? t('noteOptional') : t('instructions')}
        <textarea className={textarea} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {decision === 'needs_correction' && fields.length > 0 && (
        <details className="rounded-sm border border-rule p-3">
          <summary className="min-h-11 cursor-pointer py-2 text-dense font-medium text-accent">
            {t('fieldInstructions')}
          </summary>
          <p className="text-dense text-ink-muted">{t('fieldInstructionsHelp')}</p>
          <div className="mt-2 flex flex-col gap-3">
            {fields.map((f) => (
              <Field
                key={f.measurementId}
                label={t('fieldInstruction', { field: f.label })}
                value={instructions[f.measurementId] ?? ''}
                maxLength={500}
                onChange={(e) =>
                  setInstructions({ ...instructions, [f.measurementId]: e.target.value })
                }
              />
            ))}
          </div>
        </details>
      )}
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || (decision === 'verified' && !outcome)}>
        {pending ? t('saving') : t(stage === 'data' ? 'submitDataReview' : 'submitExpert')}
      </Button>
    </form>
  );
}

/** Graded annotation (spec: Expert annotations are graded, not treated as facts). */
export function AnnotationForm({
  runId,
  evidence,
}: {
  runId: string;
  evidence: { id: string; label: string }[];
}) {
  const t = useTranslations('Work.review');
  const router = useRouter();
  const [level, setLevel] = useState('observed_fact');
  const [statement, setStatement] = useState('');
  const [confidence, setConfidence] = useState('high');
  const [linked, setLinked] = useState<string[]>([]);
  const [alternatives, setAlternatives] = useState('');
  const [limitations, setLimitations] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex max-w-[720px] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addAnnotation({
            runId,
            level,
            statement,
            confidence,
            evidenceIds: linked,
            alternatives,
            limitations,
          });
          if (r.ok) {
            setStatement('');
            setLinked([]);
            setAlternatives('');
            setLimitations('');
            setError(null);
            router.refresh();
          } else setError(r.message);
        });
      }}
    >
      <label className="flex flex-col gap-1 text-dense font-medium">
        {t('levelLabel')}
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
        >
          {(
            [
              'observed_fact',
              'interpretation',
              'hypothesis',
              'supported_causal_conclusion',
            ] as const
          ).map((l) => (
            <option key={l} value={l}>
              {t(`level.${l}`)}
            </option>
          ))}
        </select>
      </label>
      <Field
        label={t('statement')}
        value={statement}
        onChange={(e) => setStatement(e.target.value)}
      />
      <label className="flex flex-col gap-1 text-dense font-medium">
        {t('confidenceLabel')}
        <select
          value={confidence}
          onChange={(e) => setConfidence(e.target.value)}
          className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
        >
          {(['low', 'medium', 'high'] as const).map((c) => (
            <option key={c} value={c}>
              {t(`confidenceLevel.${c}`)}
            </option>
          ))}
        </select>
      </label>
      {evidence.length > 0 && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-dense font-medium">{t('evidenceLabel')}</legend>
          {evidence.map((e) => (
            <label key={e.id} className="flex min-h-11 items-center gap-3 text-body">
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={linked.includes(e.id)}
                onChange={(x) =>
                  setLinked(x.target.checked ? [...linked, e.id] : linked.filter((i) => i !== e.id))
                }
              />
              {e.label}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-dense font-medium">
        {t('alternatives')}
        <textarea
          className={textarea}
          value={alternatives}
          onChange={(e) => setAlternatives(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-dense font-medium">
        {t('limitations')}
        <textarea
          className={textarea}
          value={limitations}
          onChange={(e) => setLimitations(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={pending || !statement.trim()}>
        {pending ? t('saving') : t('saveAnnotation')}
      </Button>
    </form>
  );
}
