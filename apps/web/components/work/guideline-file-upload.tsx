'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmGuidelineFile, startGuidelineFile } from '@/lib/design/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const KINDS = ['attachment', 'good_example', 'bad_example'] as const;

/** Add a PDF attachment or an example photo to a draft version's guidelines. */
export function GuidelineFileUpload({
  programId,
  versionId,
}: {
  programId: string;
  versionId: string;
}) {
  const t = useTranslations('Design.guidelineFiles');
  const router = useRouter();
  const ids = { kind: useId(), caption: useId(), file: useId() };
  const [kind, setKind] = useState<(typeof KINDS)[number]>('attachment');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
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
        if (!file) return setMessage(t('chooseFile'));
        start(async () => {
          setMessage(null);
          const started = await startGuidelineFile({
            versionId,
            kind,
            caption,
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
          const confirmed = await confirmGuidelineFile(started.data.id, programId);
          if (!confirmed.ok) return setMessage(confirmed.message);
          setCaption('');
          setFile(null);
          (e.target as HTMLFormElement).reset();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-[220px_1fr]">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.kind} className="text-dense font-medium text-ink">
            {t('kind')}
          </label>
          <select
            id={ids.kind}
            className={control}
            value={kind}
            onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.caption} className="text-dense font-medium text-ink">
            {t('caption')}
          </label>
          <input
            id={ids.caption}
            className={control}
            maxLength={300}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.file} className="text-dense font-medium text-ink">
          {kind === 'attachment' ? t('filePdf') : t('filePhoto')}
        </label>
        <input
          id={ids.file}
          type="file"
          accept={kind === 'attachment' ? 'application/pdf' : 'image/jpeg,image/png'}
          className="min-h-11 text-dense file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? t('uploading') : t('add')}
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
