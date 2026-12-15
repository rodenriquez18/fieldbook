'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmChecklistProof, startChecklistProof } from '@/lib/checklist/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Upload the task's proof straight to private storage, then confirm it arrived. */
export function ProofUpload({ itemId }: { itemId: string }) {
  const t = useTranslations('Checklist');
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return setMessage({ ok: false, text: t('chooseFile') });
        start(async () => {
          const started = await startChecklistProof({
            itemId,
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
          const confirmed = await confirmChecklistProof(itemId);
          if (!confirmed.ok) return setMessage({ ok: false, text: confirmed.message });
          setMessage({ ok: true, text: t('proofUploaded') });
          router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-dense font-medium">
          {t('proofFile')}
        </label>
        <input
          id={id}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="min-h-12 text-body file:mr-3 file:h-12 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-body"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
      <Button type="submit" variant="secondary" className="self-start" disabled={pending}>
        {pending ? t('uploading') : t('uploadProof')}
      </Button>
    </form>
  );
}
