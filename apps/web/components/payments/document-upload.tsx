'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  confirmPaymentDocument,
  releasePayment,
  startPaymentDocument,
} from '@/lib/payments/actions';

const MIME = ['application/pdf', 'image/jpeg', 'image/png'] as const;
type Mime = (typeof MIME)[number];

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Register, upload to private storage and confirm one finance document; returns its id. */
async function uploadDocument(
  file: File,
  input: { assignmentId: string; paymentId: string | null; kind: 'invoice' | 'proof_of_transfer' },
  path: string,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  if (!MIME.includes(file.type as Mime))
    return { ok: false, message: 'Choose a PDF, JPEG or PNG file.' };
  const started = await startPaymentDocument({
    ...input,
    fileName: file.name,
    mimeType: file.type,
    byteSize: file.size,
    sha256: await sha256Hex(file),
  });
  if (!started.ok) return started;
  const put = await fetch(started.data.signedUrl, {
    method: 'PUT',
    headers: { 'content-type': file.type, 'x-upsert': 'false' },
    body: file,
  }).catch(() => null);
  if (!put || (!put.ok && !/exists|Duplicate/i.test(await put.text())))
    return {
      ok: false,
      message: 'The file could not be uploaded. Check the connection and try again.',
    };
  const confirmed = await confirmPaymentDocument(started.data.documentId, path);
  if (!confirmed.ok) return confirmed;
  return { ok: true, id: started.data.documentId };
}

function FileField({
  id,
  label,
  onFile,
}: {
  id: string;
  label: string;
  onFile: (f: File | null) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-dense font-medium">
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="min-h-11 text-body file:mr-3 file:h-11 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-dense lg:min-h-10 lg:file:h-10"
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
    </div>
  );
}

/** The company owner uploads an invoice for the next payment (QA-069). */
export function InvoiceUpload({ assignmentId }: { assignmentId: string }) {
  const t = useTranslations('Payments');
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
          const r = await uploadDocument(
            file,
            { assignmentId, paymentId: null, kind: 'invoice' },
            '/company/payments',
          );
          setMessage(
            r.ok ? { ok: true, text: t('invoiceUploaded') } : { ok: false, text: r.message },
          );
          if (r.ok) router.refresh();
        });
      }}
    >
      <FileField id={id} label={t('invoiceFile')} onFile={setFile} />
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
      <Button
        type="submit"
        variant="secondary"
        size="dense"
        className="self-start"
        disabled={pending}
      >
        {pending ? t('uploading') : t('uploadInvoice')}
      </Button>
    </form>
  );
}

/**
 * Finance records a payment made outside Fieldbook: proof of transfer and the bank reference
 * (QA-066). Only then is it Released and the manufacturer told (QA-067).
 */
export function ReleaseForm({
  paymentId,
  assignmentId,
}: {
  paymentId: string;
  assignmentId: string;
}) {
  const t = useTranslations('Payments');
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState('');
  const [split, setSplit] = useState(false);
  const [proofId, setProofId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file && !proofId) return setMessage({ ok: false, text: t('proofRequired') });
        if (!reference.trim()) return setMessage({ ok: false, text: t('referenceRequired') });
        start(async () => {
          let proof = proofId;
          if (!proof && file) {
            const up = await uploadDocument(
              file,
              { assignmentId, paymentId, kind: 'proof_of_transfer' },
              `/payments/${assignmentId}`,
            );
            if (!up.ok) return setMessage({ ok: false, text: up.message });
            proof = up.id;
            setProofId(up.id);
          }
          if (!proof) return;
          const r = await releasePayment({
            paymentId,
            assignmentId,
            proofId: proof,
            reference,
            split,
          });
          setMessage(r.ok ? { ok: true, text: t('released') } : { ok: false, text: r.message });
          if (r.ok) router.refresh();
        });
      }}
      noValidate
    >
      <FileField id={`${id}-proof`} label={t('proofFile')} onFile={setFile} />
      <Field
        label={t('reference')}
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <label className="flex items-center gap-2 text-dense">
        <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />
        {t('splitTransfer')}
      </label>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={message.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {message.text}
        </p>
      )}
      <Button type="submit" size="dense" className="self-start" disabled={pending}>
        {pending ? t('releasing') : t('release')}
      </Button>
    </form>
  );
}
