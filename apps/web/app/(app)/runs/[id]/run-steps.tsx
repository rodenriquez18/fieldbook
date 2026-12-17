'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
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
import { recordRunStep } from '@/lib/work/actions';
import { useDraft } from '@/lib/work/drafts';
import { elapsedSeconds, formatDuration, stepLabel, stepNeedsRecord } from '@/lib/work/steps';

export interface RunStep {
  readonly id: string;
  readonly step_number: number;
  readonly title: string;
  readonly instruction: string;
  readonly timed: boolean;
  readonly planned_seconds: number | null;
  readonly variable_keys: readonly string[];
}

export interface RunStepRecord {
  readonly step_id: string;
  readonly started_at: string | null;
  readonly ended_at: string | null;
  readonly device_offset_ms: number;
  readonly note: string;
}

/**
 * The run, step by step (ADR 0009): the operator taps Start and Finish on timed steps and records
 * each step's fields at the moment it happens, judgment calls among them ("the wet mix is done",
 * what they saw and felt, how sure they are). Each step is sent once; its start time and entries
 * are kept on the device until then. Plain instructions are shown for reading only.
 */
export function RunSteps({
  runId,
  steps,
  records,
  variables,
  userId,
  preview = false,
}: {
  runId: string;
  steps: readonly RunStep[];
  records: readonly RunStepRecord[];
  variables: readonly FormVariable[];
  userId?: string;
  preview?: boolean;
}) {
  const t = useTranslations('Work.steps');
  const done = new Map(records.map((r) => [r.step_id, r]));
  const next = steps.find((s) => stepNeedsRecord(s) && !done.has(s.id));
  return (
    <ol className="flex flex-col gap-3" aria-label={t('title')}>
      {steps.map((s) => {
        const rec = done.get(s.id);
        return (
          <li
            key={s.id}
            className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
            data-testid={`step-${s.step_number}`}
          >
            <p className="text-body">
              <span className="font-semibold tabular-nums">{s.step_number}.</span>{' '}
              {s.title && <span className="font-semibold">{s.title}: </span>}
              {s.instruction}
            </p>
            {s.planned_seconds !== null && (
              <p className="text-dense text-ink-muted">
                {t('planned', { time: formatDuration(s.planned_seconds) })}
              </p>
            )}
            {rec ? (
              <RecordedStep step={s} record={rec} />
            ) : stepNeedsRecord(s) ? (
              <StepForm
                key={s.id}
                runId={runId}
                step={s}
                variables={variables.filter((v) => s.variable_keys.includes(v.key))}
                userId={userId}
                preview={preview}
                current={next?.id === s.id}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function RecordedStep({ step, record }: { step: RunStep; record: RunStepRecord }) {
  const t = useTranslations('Work.steps');
  const took = elapsedSeconds(record.started_at, record.ended_at);
  const time = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : '';
  return (
    <p className="text-dense text-ok" role="status">
      {step.timed && record.started_at && record.ended_at
        ? t('doneTimed', {
            start: time(record.started_at),
            end: time(record.ended_at),
            took: took === null ? '' : formatDuration(took),
          })
        : t('done', { time: time(record.ended_at ?? record.started_at) })}
      {record.note && <span className="block text-ink-muted">{record.note}</span>}
    </p>
  );
}

interface StepDraft {
  startedAt: string | null;
  endedAt: string | null;
  drafts: Record<string, Draft>;
  note: string;
}

function StepForm({
  runId,
  step,
  variables,
  userId,
  preview,
  current,
}: {
  runId: string;
  step: RunStep;
  variables: readonly FormVariable[];
  userId?: string | undefined;
  preview: boolean;
  current: boolean;
}) {
  const t = useTranslations('Work.steps');
  const f = useTranslations('Work.fields');
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<StepDraft>({
    startedAt: null,
    endedAt: null,
    drafts: {},
    note: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [now, setNow] = useState(() => Date.now());
  // The start time survives a reload or a dropped connection until the step is sent.
  const draft = useDraft(preview ? null : userId, `step:${runId}:${step.id}`, state, setState);
  const running = step.timed && state.startedAt !== null && state.endedAt === null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  function save() {
    const nextErrors: Record<string, string> = {};
    const payload: Record<string, Entry> = {};
    for (const v of variables) {
      const r = toEntry(v, state.drafts[v.key], state.drafts, f);
      if (r.error) nextErrors[v.key] = r.error;
      else if (r.entry) payload[v.key] = r.entry;
    }
    if (step.timed && (!state.startedAt || !state.endedAt))
      nextErrors._time = t('startFinishFirst');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const deviceNow = new Date().toISOString();
    start(async () => {
      const r = await recordRunStep({
        runId,
        stepId: step.id,
        requestId,
        startedAt: step.timed ? state.startedAt : null,
        // An untimed step happens when it is recorded: that is the moment of the call.
        endedAt: step.timed ? state.endedAt : deviceNow,
        deviceNow,
        values: payload,
        note: state.note.trim(),
      });
      if (r.ok) {
        await draft.clear();
        router.refresh();
      } else setServerError(r.message);
    });
  }

  const elapsed = state.startedAt
    ? elapsedSeconds(state.startedAt, state.endedAt ?? new Date(now).toISOString())
    : null;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview) save();
      }}
      noValidate
    >
      {current && <p className="text-dense font-medium text-accent">{t('current')}</p>}
      {step.timed && (
        <div className="flex flex-wrap items-center gap-3">
          {state.startedAt === null ? (
            <Button
              type="button"
              disabled={preview}
              onClick={() => setState({ ...state, startedAt: new Date().toISOString() })}
            >
              {t('start')}
            </Button>
          ) : state.endedAt === null ? (
            <Button
              type="button"
              onClick={() => setState({ ...state, endedAt: new Date().toISOString() })}
            >
              {t('finish')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setState({ ...state, startedAt: null, endedAt: null })}
            >
              {t('restart')}
            </Button>
          )}
          {elapsed !== null && (
            <span
              className="font-mono text-body tabular-nums"
              aria-live="off"
              data-testid="step-timer"
            >
              {formatDuration(elapsed)}
              {step.planned_seconds !== null && (
                <span className="text-ink-muted"> / {formatDuration(step.planned_seconds)}</span>
              )}
            </span>
          )}
        </div>
      )}
      {errors._time && (
        <p role="alert" className="text-dense text-bad">
          {errors._time}
        </p>
      )}
      {variables
        .filter((v) => applies(v, state.drafts))
        .map((v) => (
          <FieldInput
            key={v.key}
            v={v}
            draft={state.drafts[v.key]}
            onChange={(d) => setState({ ...state, drafts: { ...state.drafts, [v.key]: d } })}
            error={errors[v.key]}
          />
        ))}
      <Field
        label={t('note', { step: stepLabel(step) })}
        value={state.note}
        onChange={(e) => setState({ ...state, note: e.target.value })}
        maxLength={1000}
      />
      {serverError && (
        <p role="alert" className="text-dense text-bad">
          {serverError}
        </p>
      )}
      <Button type="submit" disabled={pending || preview}>
        {pending ? t('sending') : t('save', { step: stepLabel(step) })}
      </Button>
    </form>
  );
}
