'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition } from 'react';
import { Check, TextArea } from '@/components/design/inputs';
import { Button } from '@/components/ui/button';
import { reportIncident } from '@/lib/work/custody-actions';

/**
 * Report an incident (spec: Incidents and safety). Each report carries its own request id, so a
 * double tap files it once. A safety stop proposes "Aborted for safety", which is paid once verified.
 */
export function IncidentForm({ runId }: { runId: string }) {
  const t = useTranslations('Work.run.incident');
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <form
      ref={form}
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set('runId', runId);
        fd.set('requestId', requestId);
        start(async () => {
          const r = await reportIncident(fd);
          if (!r.ok) {
            setResult({ ok: false, message: r.message });
            return;
          }
          setResult({ ok: true, message: t('reported') });
          form.current?.reset();
          setRequestId(crypto.randomUUID());
          router.refresh();
        });
      }}
    >
      <TextArea label={t('what')} name="what" required />
      <TextArea label={t('actions')} name="actions" />
      <Check label={t('safetyStop')} name="safetyStop" />
      <Button type="submit" variant="destructive" disabled={pending} className="self-start">
        {pending ? t('sending') : t('report')}
      </Button>
      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={result.ok ? 'text-dense text-ok' : 'text-dense text-bad'}
        >
          {result.message}
        </p>
      )}
    </form>
  );
}
