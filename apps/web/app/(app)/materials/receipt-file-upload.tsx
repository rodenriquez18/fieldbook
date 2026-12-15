'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmReceiptFile, startReceiptFile } from '@/lib/manufacturers/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const KINDS = ['coa', 'packing_slip', 'photo', 'other'] as const;

/** Attach a certificate of analysis, packing slip or photo to a receipt. */
export function ReceiptFileUpload({ receiptId, label }: { receiptId: string; label: string }) {
  const t = useTranslations('Materials.files');
  const router = useRouter();
  const base = useId();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      aria-label={label}
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const file = fd.get('file');
        if (!(file instanceof File) || file.size === 0) return setMessage(t('chooseFile'));
        start(async () => {
          setMessage(null);
          const started = await startReceiptFile({
            receiptId,
            kind: String(fd.get('kind')),
            fileName: file.name,
            mimeType: file.type,
            byteSize: file.size,
            sha256: await sha256Hex(file),
          });
          if (!started.ok) return setMessage(started.message);
          const put = await fetch(started.data.signedUrl, {
            method: 'PUT',
            headers: { 'content-type': file.type, 'x-upsert': 'false' },
            body: file,
          }).catch(() => null);
          if (!put?.ok) return setMessage(t('uploadFailed'));
          const confirmed = await confirmReceiptFile(started.data.id);
          if (!confirmed.ok) return setMessage(confirmed.message);
          form.reset();
          router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-kind`} className="text-dense font-medium text-ink">
          {t('kindLabel')}
        </label>
        <select
          id={`${base}-kind`}
          name="kind"
          className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink lg:h-11"
        >
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`kind.${k}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-file`} className="text-dense font-medium text-ink">
          {t('file')}
        </label>
        <input
          id={`${base}-file`}
          name="file"
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="min-h-11 text-dense file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
        />
      </div>
      <Button type="submit" variant="secondary" size="dense" disabled={pending}>
        {pending ? t('uploading') : t('attach')}
      </Button>
      {message && (
        <p role="alert" className="text-dense text-bad">
          {message}
        </p>
      )}
    </form>
  );
}
