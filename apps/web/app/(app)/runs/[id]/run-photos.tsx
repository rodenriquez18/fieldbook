'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Camera } from '@/components/work/camera';
import type { OutboxPhoto } from '@/lib/work/outbox';
import { uploadPhotoNow } from '@/lib/work/upload-now';

/**
 * Production photos (spec: Data model, "production media doesn't need a check-in"): a photo of the
 * production itself, attached to the run, sent straight away.
 */
export function RunPhotos({
  runId,
  photoProtocol,
  withLocation,
}: {
  runId: string;
  photoProtocol: string;
  withLocation: boolean;
}) {
  const t = useTranslations('Work.run.photos');
  const router = useRouter();
  const [photo, setPhoto] = useState<OutboxPhoto | null>(null);
  const [key, setKey] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <Camera key={key} onPhoto={setPhoto} protocol={photoProtocol} withLocation={withLocation} />
      <Button
        type="button"
        className="self-start"
        disabled={pending || !photo}
        onClick={() =>
          start(async () => {
            if (!photo) return;
            setMessage(null);
            const r = await uploadPhotoNow(photo, { runId, sampleId: null, observationId: null });
            if (!r.ok) {
              setMessage({
                ok: false,
                text: r.message === 'upload' ? t('uploadFailed') : r.message,
              });
              return;
            }
            setMessage({ ok: true, text: t('added') });
            setPhoto(null);
            setKey((k) => k + 1);
            router.refresh();
          })
        }
      >
        {pending ? t('sending') : t('add')}
      </Button>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
