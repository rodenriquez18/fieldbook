'use client';

import type { Database } from '@/lib/supabase/database.types';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Camera } from '@/components/work/camera';
import { SUBMISSION_TONE, type SubmissionState } from '@/lib/status';
import { outbox, send, type OutboxItem, type OutboxPhoto } from '@/lib/work/outbox';

export interface ObservationVariable {
  readonly key: string;
  readonly name: string;
  readonly dataType: Database['public']['Enums']['variable_type'];
  readonly unit: string | null;
  readonly expectedMin: number | null;
  readonly expectedMax: number | null;
  readonly hardMin: number | null;
  readonly hardMax: number | null;
}

function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/**
 * A scheduled observation: values, the required photo, and the submission state shown exactly as
 * the spec names it: Draft → Saved on this device → Sending → Received by Datafield (with time).
 */
export function ObservationForm(props: {
  userId: string;
  observationId: string;
  runId: string;
  sampleId: string;
  scanMethod: 'camera' | 'typed';
  variables: ObservationVariable[];
  photoRequired: boolean;
  photoProtocol: string;
}) {
  const t = useTranslations('Work.observation');
  const s = useTranslations('Status.submission');
  const format = useFormatter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<SubmissionState>('draft');
  const [progress, setProgress] = useState(0);
  const [receivedAt, setReceivedAt] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingItem, setPendingItem] = useState<OutboxItem | null>(null);

  const attempt = useCallback(
    async (item: OutboxItem) => {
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
      }
    },
    [props.userId, t],
  );

  // Work left on this device for this observation (e.g. the connection dropped) resumes here.
  useEffect(() => {
    void outbox.all(props.userId).then((items) => {
      const item = items.find((i) => i.observationId === props.observationId);
      if (item) {
        setPendingItem(item);
        setState('saved_on_device');
      }
    });
  }, [props.userId, props.observationId]);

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
      const raw = values[v.key] ?? '';
      const note = (notes[v.key] ?? '').trim();
      if (v.dataType === 'boolean') {
        if (raw !== 'true' && raw !== 'false') nextErrors[v.key] = t('choose');
        else payload[v.key] = { value: raw === 'true' };
        continue;
      }
      const n = parseNumber(raw);
      if (n === null || (v.dataType === 'integer' && !Number.isInteger(n))) {
        nextErrors[v.key] = v.dataType === 'integer' ? t('wholeNumber') : t('enterNumber');
        continue;
      }
      if ((v.hardMin !== null && n < v.hardMin) || (v.hardMax !== null && n > v.hardMax)) {
        nextErrors[v.key] = t('impossible', {
          min: String(v.hardMin ?? ''),
          max: String(v.hardMax ?? ''),
        });
        continue;
      }
      const outside =
        (v.expectedMin !== null && n < v.expectedMin) ||
        (v.expectedMax !== null && n > v.expectedMax);
      if (outside && !note) {
        nextErrors[v.key] = t('noteRequired');
        continue;
      }
      payload[v.key] = note ? { value: n, note } : { value: n };
    }
    if (props.photoRequired && !photo) nextErrors.photo = t('photoRequired');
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
    };
    // Saved on the device first; only then sent.
    await outbox.put(props.userId, item);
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
        void submit();
      }}
    >
      {props.scanMethod === 'typed' && <p className="text-dense text-warn">{t('typedFlag')}</p>}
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
          {props.variables.map((v) =>
            v.dataType === 'boolean' ? (
              <fieldset key={v.key} className="flex flex-col gap-1">
                <legend className="text-dense font-medium text-ink">{v.name}</legend>
                {(['true', 'false'] as const).map((o) => (
                  <label key={o} className="flex min-h-11 items-center gap-3 text-body">
                    <input
                      type="radio"
                      name={v.key}
                      checked={values[v.key] === o}
                      onChange={() => setValues({ ...values, [v.key]: o })}
                      className="size-5 accent-accent"
                    />
                    {t(o === 'true' ? 'yes' : 'no')}
                  </label>
                ))}
                {errors[v.key] && <p className="text-dense text-bad">{errors[v.key]}</p>}
              </fieldset>
            ) : (
              <div key={v.key} className="flex flex-col gap-3">
                <Field
                  label={v.name}
                  inputMode={v.dataType === 'integer' ? 'numeric' : 'decimal'}
                  autoComplete="off"
                  unit={v.unit ?? undefined}
                  help={
                    v.expectedMin !== null && v.expectedMax !== null
                      ? t('expected', { min: String(v.expectedMin), max: String(v.expectedMax) })
                      : undefined
                  }
                  value={values[v.key] ?? ''}
                  onChange={(e) => setValues({ ...values, [v.key]: e.target.value })}
                  error={errors[v.key]}
                />
                {(() => {
                  const n = parseNumber(values[v.key] ?? '');
                  const outside =
                    n !== null &&
                    ((v.expectedMin !== null && n < v.expectedMin) ||
                      (v.expectedMax !== null && n > v.expectedMax));
                  return outside ? (
                    <Field
                      label={t('rangeNote')}
                      help={t('rangeHelp')}
                      value={notes[v.key] ?? ''}
                      onChange={(e) => setNotes({ ...notes, [v.key]: e.target.value })}
                    />
                  ) : null;
                })()}
              </div>
            ),
          )}
          {props.photoRequired && (
            <section className="flex flex-col gap-2">
              <h3 className="text-dense font-medium">{t('photo')}</h3>
              <Camera onPhoto={setPhoto} protocol={props.photoProtocol} />
              {errors.photo && <p className="text-dense text-bad">{errors.photo}</p>}
            </section>
          )}
          <Button type="submit" disabled={state === 'sending'}>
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
