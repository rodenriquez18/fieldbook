'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { confirmInstrumentFile, registerInstrumentFile } from '@/lib/work/instrument-actions';
import type { Instrument } from './production-form';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Attach an instrument or data-logger export (CSV) to the run (spec: Measurements and instrument
 * data). The file goes straight to private storage; the worker parses it into readings and keeps the
 * original unchanged. This needs a connection: instrument exports are usually attached from a
 * computer, not captured in the field.
 */
export function InstrumentUpload({
  runId,
  instruments,
}: {
  runId: string;
  instruments: readonly Instrument[];
}) {
  const t = useTranslations('Work.instruments');
  const router = useRouter();
  const [equipmentId, setEquipmentId] = useState(instruments[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const id = useId();

  function submit() {
    if (!file || !equipmentId) {
      setMessage({ ok: false, text: t('chooseFile') });
      return;
    }
    start(async () => {
      setMessage(null);
      const reg = await registerInstrumentFile({
        runId,
        requestId,
        equipmentId,
        fileName: file.name,
        mimeType: file.type,
        byteSize: file.size,
        sha256: await sha256Hex(file),
      });
      if (!reg.ok) {
        setMessage({ ok: false, text: reg.message });
        return;
      }
      const put = await fetch(reg.data.signedUrl, {
        method: 'PUT',
        headers: { 'content-type': reg.data.mimeType, 'x-upsert': 'false' },
        body: file,
      }).catch(() => null);
      // "Already exists": an earlier attempt stored it; confirming checks the stored size.
      if (!put || (!put.ok && !/exists|Duplicate/i.test(await put.text()))) {
        setMessage({ ok: false, text: t('uploadFailed') });
        return;
      }
      const ok = await confirmInstrumentFile(runId, reg.data.fileId);
      if (!ok.ok) {
        setMessage({ ok: false, text: ok.message });
        return;
      }
      setMessage({ ok: true, text: t('uploaded', { name: file.name }) });
      setFile(null);
      setRequestId(crypto.randomUUID());
      router.refresh();
    });
  }

  if (instruments.length === 0)
    return <p className="text-body text-ink-muted">{t('noInstruments')}</p>;

  return (
    <form
      className="flex max-w-[720px] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-instrument`} className="text-dense font-medium">
          {t('instrument')}
        </label>
        <select
          id={`${id}-instrument`}
          className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
          value={equipmentId}
          onChange={(e) => setEquipmentId(e.target.value)}
        >
          {instruments.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-file`} className="text-dense font-medium">
          {t('file')}
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept=".csv,.txt,.tsv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="min-h-12 text-body font-normal file:mr-3 file:h-12 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-body"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setRequestId(crypto.randomUUID());
          }}
        />
      </div>
      <p className="text-dense text-ink-muted">{t('fileHelp')}</p>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? t('uploading') : t('upload')}
      </Button>
    </form>
  );
}
