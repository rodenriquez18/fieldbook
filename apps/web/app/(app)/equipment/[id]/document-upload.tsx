'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmEquipmentDocument, startEquipmentDocument } from '@/lib/manufacturers/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const KINDS = ['manual', 'iq', 'oq', 'pq', 'other'] as const;

/** Add a manual or an IQ/OQ/PQ record to a machine (decision 0006). */
export function DocumentUpload({ equipmentId }: { equipmentId: string }) {
  const t = useTranslations('Equipment.documents');
  const router = useRouter();
  const ids = { kind: useId(), title: useId(), date: useId(), file: useId() };
  const [kind, setKind] = useState<(typeof KINDS)[number]>('manual');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const control =
    'h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink lg:h-11';
  const qualification = kind === 'iq' || kind === 'oq' || kind === 'pq';
  return (
    <form
      aria-label={t('add')}
      className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const file = fd.get('file');
        if (!(file instanceof File) || file.size === 0) return setMessage(t('chooseFile'));
        start(async () => {
          setMessage(null);
          const started = await startEquipmentDocument({
            equipmentId,
            kind,
            title: String(fd.get('title') ?? ''),
            performedOn: String(fd.get('performedOn') ?? ''),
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
          const confirmed = await confirmEquipmentDocument(started.data.id, equipmentId);
          if (!confirmed.ok) return setMessage(confirmed.message);
          form.reset();
          setKind('manual');
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.kind} className="text-dense font-medium text-ink">
            {t('kindLabel')}
          </label>
          <select
            id={ids.kind}
            className={control}
            value={kind}
            onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kind.${k}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={ids.title} className="text-dense font-medium text-ink">
            {t('title')}
          </label>
          <input id={ids.title} name="title" required maxLength={200} className={control} />
        </div>
        {qualification && (
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.date} className="text-dense font-medium text-ink">
              {t('performedOn')}
            </label>
            <input
              id={ids.date}
              name="performedOn"
              type="date"
              required
              max={new Date().toISOString().slice(0, 10)}
              className={control}
            />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.file} className="text-dense font-medium text-ink">
          {t('file')}
        </label>
        <input
          id={ids.file}
          name="file"
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="min-h-11 text-dense file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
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
