'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmSop, startSop } from '@/lib/manufacturers/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Publish an SOP, or a new version of one (same code). */
export function SopUpload() {
  const t = useTranslations('Sops.publish');
  const router = useRouter();
  const base = useId();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const control =
    'h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink lg:h-11';
  return (
    <form
      aria-label={t('title')}
      className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const file = fd.get('file');
        if (!(file instanceof File) || file.size === 0) return setMessage(t('chooseFile'));
        const s = (n: string) => String(fd.get(n) ?? '').trim();
        start(async () => {
          setMessage(null);
          const started = await startSop({
            code: s('code'),
            title: s('title'),
            summary: s('summary'),
            effectiveOn: s('effectiveOn'),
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
          const confirmed = await confirmSop(started.data.id);
          if (!confirmed.ok) return setMessage(confirmed.message);
          form.reset();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        {(
          [
            ['code', t('code'), { required: true, maxLength: 20, placeholder: 'SOP-001' }],
            ['title', t('name'), { required: true, maxLength: 200 }],
            ['effectiveOn', t('effectiveOn'), { required: true, type: 'date' }],
          ] as const
        ).map(([name, label, props]) => (
          <div key={name} className="flex flex-col gap-1">
            <label htmlFor={`${base}-${name}`} className="text-dense font-medium text-ink">
              {label}
            </label>
            <input id={`${base}-${name}`} name={name} className={control} {...props} />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-summary`} className="text-dense font-medium text-ink">
          {t('summary')}
        </label>
        <textarea
          id={`${base}-summary`}
          name="summary"
          maxLength={2000}
          className="min-h-24 rounded-sm border border-rule-strong bg-surface px-3 py-2 text-body text-ink"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-file`} className="text-dense font-medium text-ink">
          {t('file')}
        </label>
        <input
          id={`${base}-file`}
          name="file"
          type="file"
          accept="application/pdf"
          className="min-h-11 text-dense file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? t('uploading') : t('submit')}
        </Button>
        {message && (
          <p role="alert" className="text-dense text-bad">
            {message}
          </p>
        )}
      </div>
    </form>
  );
}
