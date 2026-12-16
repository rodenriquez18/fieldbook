'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Camera } from '@/components/work/camera';
import { VideoRecorder } from '@/components/work/video-recorder';
import {
  applies,
  FieldInput,
  toEntry,
  type Draft,
  type FormVariable,
} from '@/components/work/field-input';
import { SUBMISSION_TONE, type SubmissionState } from '@/lib/status';
import { useDraft } from '@/lib/work/drafts';
import {
  outbox,
  send,
  type OutboxItem,
  type OutboxPhoto,
  type OutboxVideo,
} from '@/lib/work/outbox';

export type ObservationVariable = FormVariable;

/**
 * A scheduled observation: values, the required photo, and the submission state shown exactly as
 * the spec names it: Draft → Saved on this device → Sending → Received by Datafield (with time).
 */
export function ObservationForm(props: {
  userId: string;
  /** The scheduled observation, or null for an unscheduled check. */
  observationId: string | null;
  runId: string;
  sampleId: string;
  scanMethod: 'camera' | 'typed';
  variables: ObservationVariable[];
  photoRequired: boolean;
  /** The design requires a short video at this observation. */
  videoRequired?: boolean;
  /** The sample's code: the camera looks for its QR label (spec: Quality check, "Label visible"). */
  sampleCode?: string;
  /** The check-in requires the sample's label in the photo. */
  labelRequired?: boolean;
  photoProtocol: string;
  /** The program records photo location and the company consented. */
  withLocation?: boolean;
  /** Designer preview: shown exactly as an operator sees it, never submitted. */
  preview?: boolean;
}) {
  const t = useTranslations('Work.observation');
  const s = useTranslations('Status.submission');
  const format = useFormatter();
  const f = useTranslations('Work.fields');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [video, setVideo] = useState<OutboxVideo | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<SubmissionState>('draft');
  const [progress, setProgress] = useState(0);
  const [receivedAt, setReceivedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingItem, setPendingItem] = useState<OutboxItem | null>(null);
  // EC-01: values typed so far save themselves every few seconds and come back on reopen.
  const draft = useDraft(
    props.preview ? null : props.userId,
    `observation:${props.observationId ?? `unscheduled:${props.sampleId}`}`,
    drafts,
    setDrafts,
  );

  const inFlight = useRef(false);
  const attempt = useCallback(
    async (item: OutboxItem) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setState('sending');
      setProgress(0);
      const r = await send(props.userId, item, setProgress);
      if (r.ok) {
        setState('received');
        setReceivedAt(r.receivedAt);
        setPendingItem(null);
        setMessage(null);
        // No refresh here: the confirmation must stay on screen ("safe to leave"). The schedule
        // below updates on the next visit.
      } else {
        setState('saved_on_device');
        setMessage(r.retry ? t('willRetry') : r.message);
        setRetryable(r.retry);
      }
      inFlight.current = false;
    },
    [props.userId, t],
  );
  const [retryable, setRetryable] = useState(true);

  // A dropped upload resumes by itself every 15 seconds while online (QA-011); each step is
  // idempotent, so a retry continues where the last attempt stopped and never duplicates.
  useEffect(() => {
    if (!pendingItem || state !== 'saved_on_device' || !retryable) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) void attempt(pendingItem);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [pendingItem, state, retryable, attempt]);

  // Work left on this device for this observation (e.g. the connection dropped) resumes here.
  useEffect(() => {
    void outbox.all(props.userId).then((items) => {
      const item = items.find((i) =>
        props.observationId
          ? i.observationId === props.observationId
          : i.observationId === null && i.sampleId === props.sampleId,
      );
      if (item) {
        setPendingItem(item);
        setState('saved_on_device');
      }
    });
  }, [props.userId, props.observationId, props.sampleId]);

  useEffect(() => {
    if (!pendingItem) return;
    const retry = () => void attempt(pendingItem);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [pendingItem, attempt]);

  async function submit() {
    const nextErrors: Record<string, string> = {};
    const payload: OutboxItem['values'] = {};
    for (const v of props.variables) {
      const r = toEntry(v, drafts[v.key], drafts, f);
      if (r.error) nextErrors[v.key] = r.error;
      else if (r.entry) payload[v.key] = r.entry;
    }
    if (props.photoRequired && !photo) nextErrors.photo = t('photoRequired');
    if (props.videoRequired && !video) nextErrors.video = t('videoRequired');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    const item: OutboxItem = {
      id: crypto.randomUUID(),
      observationId: props.observationId,
      runId: props.runId,
      sampleId: props.sampleId,
      scanMethod: props.scanMethod,
      values: payload,
      note: '',
      photo,
      video,
      savedAt: new Date().toISOString(),
    };
    // Saved on the device first; only then sent. The outbox now holds it, so the draft goes.
    await outbox.put(props.userId, item);
    await draft.clear();
    setPendingItem(item);
    setState('saved_on_device');
    await attempt(item);
  }

  if (state === 'received') {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-md border border-ok bg-ok-tint p-4">
        <Badge tone="ok">
          {s('received', {
            time: format.dateTime(new Date(receivedAt ?? Date.now()), { timeStyle: 'short' }),
          })}
        </Badge>
        <p className="text-body">{t('safeToLeave')}</p>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="flex max-w-[720px] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!props.preview) void submit();
      }}
    >
      {props.scanMethod === 'typed' && <p className="text-dense text-warn">{t('typedFlag')}</p>}
      {draft.restoredAt && !pendingItem && (
        <p role="status" className="text-dense text-ink-muted">
          {t('draftRestored')}
        </p>
      )}
      {pendingItem && state !== 'sending' ? (
        <div className="flex flex-col gap-3 rounded-md border border-warn bg-warn-tint p-4">
          <Badge tone={SUBMISSION_TONE.saved_on_device}>{s('saved_on_device')}</Badge>
          <p className="text-body">{t('waitingToSend')}</p>
          {message && <p className="text-dense text-ink-muted">{message}</p>}
          <Button type="button" onClick={() => void attempt(pendingItem)}>
            {t('sendNow')}
          </Button>
        </div>
      ) : null}
      {!pendingItem && (
        <>
          {props.variables
            .filter((v) => applies(v, drafts))
            .map((v) => (
              <FieldInput
                key={v.key}
                v={v}
                draft={drafts[v.key]}
                onChange={(d) => setDrafts({ ...drafts, [v.key]: d })}
                error={errors[v.key]}
              />
            ))}
          {props.photoRequired && (
            <section className="flex flex-col gap-2">
              <h3 className="text-dense font-medium">{t('photo')}</h3>
              <Camera
                onPhoto={setPhoto}
                protocol={props.photoProtocol}
                withLocation={props.withLocation ?? false}
                expectedLabel={props.sampleCode ?? null}
                labelRequired={props.labelRequired ?? false}
              />
              {errors.photo && <p className="text-dense text-bad">{errors.photo}</p>}
            </section>
          )}
          {props.videoRequired && (
            <section className="flex flex-col gap-2">
              <h3 className="text-dense font-medium">{t('video')}</h3>
              <p className="text-dense text-ink-muted">{t('videoHint')}</p>
              <VideoRecorder
                onVideo={(v) => {
                  setVideo(v);
                  if (v) setErrors(({ video: _gone, ...rest }) => rest);
                }}
              />
              {errors.video && <p className="text-dense text-bad">{errors.video}</p>}
            </section>
          )}
          <Button type="submit" disabled={state === 'sending' || props.preview === true}>
            {state === 'sending' ? s('sending', { percent: progress }) : t('submit')}
          </Button>
        </>
      )}
      {state === 'sending' && (
        <Badge tone={SUBMISSION_TONE.sending}>{s('sending', { percent: progress })}</Badge>
      )}
    </form>
  );
}
