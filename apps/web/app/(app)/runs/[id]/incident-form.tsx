'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import { Check, TextArea } from '@/components/design/inputs';
import { Button } from '@/components/ui/button';
import { Camera } from '@/components/work/camera';
import { attachIncidentPhoto, reportIncident } from '@/lib/work/custody-actions';
import type { OutboxPhoto } from '@/lib/work/outbox';
import { uploadPhotoNow } from '@/lib/work/upload-now';

/**
 * Report an incident (spec: Incidents and safety). Each report carries its own request id, so a
 * double tap files it once. A safety stop proposes "Aborted for safety", which is paid once verified.
 */
export function IncidentForm({
  runId,
  photoProtocol,
  withLocation,
}: {
  runId: string;
  photoProtocol: string;
  withLocation: boolean;
}) {
  const t = useTranslations('Work.run.incident');
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  return (
    <form
      ref={form}
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set('runId', runId);
        fd.set('requestId', requestId);
        start(async () => {
          const r = await reportIncident(fd);
          if (!r.ok) {
            setResult({ ok: false, message: r.message });
            return;
          }
          // The incident is filed first; a photo that then fails to send never loses the report.
          if (photo) {
            const sent = await uploadPhotoNow(photo, {
              runId,
              sampleId: null,
              observationId: null,
            });
            const linked = sent.ok
              ? await attachIncidentPhoto(r.data, sent.evidenceId, runId)
              : sent;
            if (!linked.ok) {
              setResult({ ok: false, message: t('photoFailed') });
              router.refresh();
              return;
            }
          }
          setResult({ ok: true, message: t('reported') });
          setPhoto(null);
          setCameraKey((k) => k + 1);
          form.current?.reset();
          setRequestId(crypto.randomUUID());
          router.refresh();
        });
      }}
    >
      <TextArea label={t('what')} name="what" required />
      <TextArea label={t('actions')} name="actions" />
      <Check label={t('safetyStop')} name="safetyStop" />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-dense font-medium">{t('photo')}</legend>
        <Camera
          key={cameraKey}
          onPhoto={setPhoto}
          protocol={photoProtocol}
          withLocation={withLocation}
        />
      </fieldset>
      <Button type="submit" variant="destructive" disabled={pending} className="self-start">
        {pending ? t('sending') : t('report')}
      </Button>
      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={result.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {result.message}
        </p>
      )}
    </form>
  );
}
