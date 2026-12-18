'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Camera } from '@/components/work/camera';
import { confirmEvidence, recordEvidenceLocation, startEvidenceUpload } from '@/lib/work/actions';
import type { OutboxPhoto } from '@/lib/work/outbox';
import { answerEvidenceRequest } from '@/lib/work/review-actions';

/**
 * A random evidence request (spec: Detection and audit controls): Datafield asks for a live photo
 * of this sample, with the one-time code shown here held in frame beside the label, before the
 * time limit. The photo is taken in the app and sent straight away (a connection is needed); an
 * unanswered request flags the run for audit (QA-029).
 */
export function LivePhotoRequest({
  request,
  runId,
  sampleId,
  photoProtocol,
  due,
  withLocation = false,
}: {
  request: { id: string; code: string };
  runId: string;
  sampleId: string;
  photoProtocol: string;
  due: string;
  withLocation?: boolean;
}) {
  const t = useTranslations('Work.sample.livePhoto');
  const router = useRouter();
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function send() {
    if (!photo) {
      setMessage({ ok: false, text: t('takeFirst') });
      return;
    }
    if (photo.captureMethod !== 'in_app') {
      setMessage({ ok: false, text: t('inAppOnly') });
      return;
    }
    start(async () => {
      setMessage(null);
      const started = await startEvidenceUpload({
        // The phone's clock as it sends (ADR 0009), not when the record was made.
        deviceNow: new Date().toISOString(),
        requestId: photo.requestId,
        runId,
        sampleId,
        observationId: null,
        mimeType: photo.mimeType,
        byteSize: photo.blob.size,
        sha256: photo.sha256,
        width: photo.width,
        height: photo.height,
        captureMethod: photo.captureMethod,
        quality: photo.quality,
        overrideReason: photo.overrideReason,
        capturedAt: photo.capturedAt,
        captureSessionId: photo.captureSessionId,
        device: photo.device,
      });
      if (!started.ok) {
        setMessage({ ok: false, text: started.message });
        return;
      }
      if (photo.location) await recordEvidenceLocation(started.data.evidenceId, photo.location);
      const put = await fetch(started.data.signedUrl, {
        method: 'PUT',
        headers: { 'content-type': photo.mimeType, 'x-upsert': 'false' },
        body: photo.blob,
      }).catch(() => null);
      if (!put || (!put.ok && !/exists|Duplicate/i.test(await put.text()))) {
        setMessage({ ok: false, text: t('uploadFailed') });
        return;
      }
      const confirmed = await confirmEvidence(started.data.evidenceId);
      if (!confirmed.ok) {
        setMessage({ ok: false, text: confirmed.message });
        return;
      }
      const answered = await answerEvidenceRequest(request.id, started.data.evidenceId, sampleId);
      if (!answered.ok) {
        setMessage({ ok: false, text: answered.message });
        return;
      }
      setMessage({ ok: true, text: t('sent') });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-body">{t('instructions', { due })}</p>
      <p className="self-start rounded-md border-2 border-ink px-4 py-2 font-mono text-[2rem] leading-tight tracking-[0.2em]">
        <span className="sr-only">{t('codeLabel')} </span>
        {request.code}
      </p>
      <Camera onPhoto={setPhoto} protocol={photoProtocol} withLocation={withLocation} />
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
      <Button type="button" className="self-start" disabled={pending} onClick={send}>
        {pending ? t('sending') : t('send')}
      </Button>
    </div>
  );
}
