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
import { Camera } from '@/components/work/camera';
import { VideoRecorder } from '@/components/work/video-recorder';
import type { OutboxPhoto, OutboxVideo } from '@/lib/work/outbox';
import { uploadPhotoNow, uploadVideoNow } from '@/lib/work/upload-now';
import { useDraft } from '@/lib/work/drafts';
import { sendStep, stepQueue, type QueuedStep } from '@/lib/work/step-queue';
import { elapsedSeconds, formatDuration, stepLabel, stepNeedsRecord } from '@/lib/work/steps';

export interface RunStep {
  readonly id: string;
  readonly step_number: number;
  readonly title: string;
  readonly instruction: string;
  readonly timed: boolean;
  readonly planned_seconds: number | null;
  readonly variable_keys: readonly string[];
  /** A photo and/or a short video is taken at this step (ADR 0009). */
  readonly photo_required?: boolean;
  readonly video_required?: boolean;
}

export interface RunStepRecord {
  readonly step_id: string;
  readonly started_at: string | null;
  readonly ended_at: string | null;
  readonly device_offset_ms: number;
  readonly note: string;
  /** Photos and videos attached to the step. */
  readonly photos?: number;
  readonly videos?: number;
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
  photoProtocol = '',
  withLocation = false,
}: {
  runId: string;
  steps: readonly RunStep[];
  records: readonly RunStepRecord[];
  variables: readonly FormVariable[];
  userId?: string;
  preview?: boolean;
  photoProtocol?: string;
  withLocation?: boolean;
}) {
  const t = useTranslations('Work.steps');
  const router = useRouter();
  const done = new Map(records.map((r) => [r.step_id, r]));
  // Steps saved on this phone and not yet received: shown as such, sent when back online.
  const [queued, setQueued] = useState<QueuedStep[]>([]);
  useEffect(() => {
    if (!userId || typeof indexedDB === 'undefined') return;
    const read = () =>
      void stepQueue
        .all(userId)
        .then((all) => setQueued(all.filter((q) => q.runId === runId)))
        .catch(() => undefined);
    read();
    window.addEventListener('fieldbook-outbox', read);
    return () => window.removeEventListener('fieldbook-outbox', read);
  }, [userId, runId]);
  const waiting = new Map(
    queued.filter((q) => !done.has(q.stepId)).map((q) => [q.stepId, q] as const),
  );
  const next = steps.find((s) => stepNeedsRecord(s) && !done.has(s.id) && !waiting.has(s.id));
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
            ) : waiting.has(s.id) ? (
              <WaitingStep
                queued={waiting.get(s.id) as QueuedStep}
                userId={userId ?? ''}
                onSent={() => router.refresh()}
              />
            ) : stepNeedsRecord(s) ? (
              <StepForm
                key={s.id}
                runId={runId}
                step={s}
                variables={variables.filter((v) => s.variable_keys.includes(v.key))}
                userId={userId}
                preview={preview}
                current={next?.id === s.id}
                photoProtocol={photoProtocol}
                withLocation={withLocation}
                onQueued={(q) => setQueued((all) => [...all, q])}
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
      {(record.photos ?? 0) + (record.videos ?? 0) > 0 && (
        <span className="block text-ink-muted">
          {t('media', { photos: record.photos ?? 0, videos: record.videos ?? 0 })}
        </span>
      )}
      {record.note && <span className="block text-ink-muted">{record.note}</span>}
    </p>
  );
}

interface StepDraft {
  startedAt: string | null;
  endedAt: string | null;
  drafts: Record<string, Draft>;
  note: string;
  /** Photos and videos already sent from this step, attached when it is saved. */
  media?: { id: string; kind: 'photo' | 'video' }[];
}

function StepForm({
  runId,
  step,
  variables,
  userId,
  preview,
  current,
  photoProtocol,
  withLocation,
  onQueued,
}: {
  runId: string;
  step: RunStep;
  variables: readonly FormVariable[];
  userId?: string | undefined;
  preview: boolean;
  current: boolean;
  photoProtocol: string;
  withLocation: boolean;
  onQueued: (q: QueuedStep) => void;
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
    const media = state.media ?? [];
    if (step.photo_required && !media.some((m) => m.kind === 'photo'))
      nextErrors._media = t('photoFirst');
    else if (step.video_required && !media.some((m) => m.kind === 'video'))
      nextErrors._media = t('videoFirst');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const deviceNow = new Date().toISOString();
    start(async () => {
      const queued: QueuedStep = {
        requestId,
        runId,
        stepId: step.id,
        startedAt: step.timed ? state.startedAt : null,
        // An untimed step happens when it is recorded: that is the moment of the call.
        endedAt: step.timed ? state.endedAt : deviceNow,
        values: payload,
        note: state.note.trim(),
        evidence: media.map((m) => m.id),
        savedAt: deviceNow,
      };
      if (preview || !userId) return;
      // Saved on the device first, so a lost connection loses nothing (ADR 0009).
      await stepQueue.put(userId, queued);
      await draft.clear();
      const r = await sendStep(userId, queued);
      if (r.ok) router.refresh();
      else onQueued(queued);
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
      {(step.photo_required || step.video_required) && (
        <StepMedia
          runId={runId}
          step={step}
          media={state.media ?? []}
          onAdd={(m) => setState({ ...state, media: [...(state.media ?? []), m] })}
          preview={preview}
          photoProtocol={photoProtocol}
          withLocation={withLocation}
        />
      )}
      {errors._media && (
        <p role="alert" className="text-dense text-bad">
          {errors._media}
        </p>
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
      <Button type="submit" disabled={pending || preview}>
        {pending ? t('sending') : t('save', { step: stepLabel(step) })}
      </Button>
    </form>
  );
}

/**
 * The step's photo (the scale at weighing, the ingredient label) and short video (the hand squeeze
 * call), sent as soon as they are taken; they attach to the step when it is saved (ADR 0009).
 */
function StepMedia({
  runId,
  step,
  media,
  onAdd,
  preview,
  photoProtocol,
  withLocation,
}: {
  runId: string;
  step: RunStep;
  media: readonly { id: string; kind: 'photo' | 'video' }[];
  onAdd: (m: { id: string; kind: 'photo' | 'video' }) => void;
  preview: boolean;
  photoProtocol: string;
  withLocation: boolean;
}) {
  const t = useTranslations('Work.steps');
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [video, setVideo] = useState<OutboxVideo | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const photos = media.filter((m) => m.kind === 'photo').length;
  const videos = media.filter((m) => m.kind === 'video').length;
  const send = (kind: 'photo' | 'video') =>
    start(async () => {
      setMessage(null);
      const r =
        kind === 'photo' && photo
          ? await uploadPhotoNow(photo, { runId, sampleId: null, observationId: null })
          : kind === 'video' && video
            ? await uploadVideoNow(video, { runId })
            : null;
      if (!r) return;
      if (!r.ok) {
        setMessage({ ok: false, text: r.message === 'upload' ? t('uploadFailed') : r.message });
        return;
      }
      onAdd({ id: r.evidenceId, kind });
      setMessage({ ok: true, text: kind === 'photo' ? t('photoAdded') : t('videoAdded') });
      if (kind === 'photo') setPhoto(null);
      else setVideo(null);
      setCameraKey((k) => k + 1);
    });
  return (
    <fieldset className="flex flex-col gap-3 rounded-sm border border-rule p-3">
      <legend className="px-1 text-dense font-medium">
        {t('mediaTitle', { step: stepLabel(step) })}
      </legend>
      {step.photo_required && (
        <div className="flex flex-col gap-2">
          <Camera
            key={`p${cameraKey}`}
            onPhoto={setPhoto}
            protocol={photoProtocol}
            withLocation={withLocation}
          />
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={preview || pending || !photo}
            onClick={() => send('photo')}
          >
            {t('addPhoto')}
          </Button>
        </div>
      )}
      {step.video_required && (
        <div className="flex flex-col gap-2">
          <VideoRecorder key={`v${cameraKey}`} onVideo={setVideo} />
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={preview || pending || !video}
            onClick={() => send('video')}
          >
            {t('addVideo')}
          </Button>
        </div>
      )}
      <p className="text-dense text-ink-muted" data-testid={`step-media-${step.step_number}`}>
        {t('media', { photos, videos })}
      </p>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
    </fieldset>
  );
}

/** A step saved on this phone but not received yet, or refused by the server (with its reason). */
function WaitingStep({
  queued,
  userId,
  onSent,
}: {
  queued: QueuedStep;
  userId: string;
  onSent: () => void;
}) {
  const t = useTranslations('Work.steps');
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(queued.lastError ?? null);
  return (
    <div className="flex flex-col gap-2" data-testid={`step-waiting-${queued.stepId}`}>
      <p role="status" className="text-dense text-warn">
        {error ? t('refused', { reason: error }) : t('savedOnPhone')}
      </p>
      <div className="flex flex-wrap gap-2">
        {!error && (
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await sendStep(userId, queued);
                if (r.ok) onSent();
                else if (!r.offline) setError(r.message);
              })
            }
          >
            {pending ? t('sending') : t('sendNow')}
          </Button>
        )}
        {error && (
          <Button
            type="button"
            variant="tertiary"
            onClick={() =>
              start(async () => void (await stepQueue.remove(userId, queued.requestId)))
            }
          >
            {t('discard')}
          </Button>
        )}
      </div>
    </div>
  );
}
