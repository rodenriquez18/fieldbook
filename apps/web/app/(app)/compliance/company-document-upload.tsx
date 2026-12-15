'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useTransition, useState } from 'react';
import { Button } from '@/components/ui/button';
import { confirmCompanyDocument, startCompanyDocument } from '@/lib/manufacturers/actions';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const KINDS = ['registration', 'permit', 'certificate', 'insurance', 'other'] as const;

/** Add a registration, permit, certificate or insurance document (decision 0006). */
export function CompanyDocumentUpload({ organizationId }: { organizationId: string }) {
  const t = useTranslations('Compliance.upload');
  const k = useTranslations('Compliance.kind');
  const router = useRouter();
  const base = useId();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const control =
    'h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body text-ink lg:h-11';
  const field = (name: string, label: string, props: Record<string, unknown> = {}) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${base}-${name}`} className="text-dense font-medium text-ink">
        {label}
      </label>
      <input id={`${base}-${name}`} name={name} className={control} {...props} />
    </div>
  );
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
          const started = await startCompanyDocument({
            organizationId,
            kind: s('kind'),
            title: s('title'),
            reference: s('reference'),
            issuer: s('issuer'),
            jurisdiction: s('jurisdiction'),
            issuedOn: s('issuedOn'),
            expiresOn: s('expiresOn'),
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
          const confirmed = await confirmCompanyDocument(started.data.id);
          if (!confirmed.ok) return setMessage(confirmed.message);
          form.reset();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${base}-kind`} className="text-dense font-medium text-ink">
            {t('kind')}
          </label>
          <select id={`${base}-kind`} name="kind" className={control} defaultValue="registration">
            {KINDS.map((x) => (
              <option key={x} value={x}>
                {k(x)}
              </option>
            ))}
          </select>
        </div>
        {field('title', t('name'), { required: true, maxLength: 200 })}
        {field('reference', t('reference'), { maxLength: 120 })}
        {field('issuer', t('issuer'), { maxLength: 200 })}
        {field('jurisdiction', t('jurisdiction'), { maxLength: 120 })}
        {field('issuedOn', t('issuedOn'), { type: 'date' })}
        {field('expiresOn', t('expiresOn'), { type: 'date' })}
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
