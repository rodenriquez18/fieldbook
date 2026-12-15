'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import {
  confirmCalibrationCertificate,
  startCalibrationCertificate,
} from '@/lib/manufacturers/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Attach the certificate file to one calibration record (PDF, JPEG or PNG). */
export function CertificateUpload({
  calibrationId,
  label,
}: {
  calibrationId: string;
  label: string;
}) {
  const t = useTranslations('Manufacturers');
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return setMessage({ ok: false, text: t('chooseFile') });
        start(async () => {
          const started = await startCalibrationCertificate({
            calibrationId,
            fileName: file.name,
            mimeType: file.type,
            byteSize: file.size,
            sha256: await sha256Hex(file),
          });
          if (!started.ok) return setMessage({ ok: false, text: started.message });
          const put = await fetch(started.data.signedUrl, {
            method: 'PUT',
            headers: { 'content-type': file.type, 'x-upsert': 'false' },
            body: file,
          }).catch(() => null);
          if (!put?.ok) return setMessage({ ok: false, text: t('uploadFailed') });
          const confirmed = await confirmCalibrationCertificate(calibrationId);
          if (!confirmed.ok) return setMessage({ ok: false, text: confirmed.message });
          router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-dense font-medium text-ink">
          {label}
        </label>
        <input
          id={id}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="min-h-11 text-dense file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <Button type="submit" variant="secondary" size="dense" disabled={pending}>
        {pending ? t('uploading') : t('attachCertificate')}
      </Button>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
