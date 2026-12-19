'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Scanner } from '@/app/(app)/scan/scanner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { lookupEquipment, recordEquipmentCheck } from '@/lib/work/instrument-actions';

type Item = {
  code: string;
  name: string;
  model: string;
  calibrated: boolean;
  method: 'camera' | 'typed';
  readingOk: boolean;
};

/**
 * The equipment check before the first batch (ADR 0009): scan each machine and Tenkara sensor,
 * confirm each one is reading, then record the check. The server decides whether it passes.
 */
export function EquipmentCheckForm({ runId }: { runId: string }) {
  const t = useTranslations('Work.equipmentCheck');
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-col gap-4">
      <Scanner
        text={{
          explain: t('explain'),
          typeId: t('typeId'),
          typeHelp: t('typeHelp'),
          submit: t('add'),
          placeholder: 'EQ-1A2B3C4D',
        }}
        onScan={async (code, method) => {
          const r = await lookupEquipment(code);
          if (!r.ok) return r.message;
          if (r.data.retired) return t('retired', { name: r.data.name });
          setItems((xs) =>
            xs.some((x) => x.code === r.data.code)
              ? xs
              : [...xs, { ...r.data, method, readingOk: false }],
          );
          return null;
        }}
      />
      {items.length > 0 && (
        <ul
          aria-label={t('listLabel')}
          className="divide-y divide-rule rounded-md border border-rule bg-surface"
        >
          {items.map((x) => (
            <li key={x.code} className="flex flex-col gap-2 px-4 py-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body">
                  {[x.name, x.model].filter(Boolean).join(' ')}{' '}
                  <span className="font-mono text-dense text-ink-muted">{x.code}</span>
                </span>
                <Badge tone={x.calibrated ? 'ok' : 'warn'}>
                  {x.calibrated ? t('calibrated') : t('notCalibrated')}
                </Badge>
              </span>
              <label className="flex min-h-11 items-center gap-3 text-body">
                <input
                  type="checkbox"
                  className="size-5 accent-accent"
                  checked={x.readingOk}
                  onChange={(e) =>
                    setItems((xs) =>
                      xs.map((y) =>
                        y.code === x.code ? { ...y, readingOk: e.target.checked } : y,
                      ),
                    )
                  }
                />
                {t('reading', { name: x.name })}
              </label>
            </li>
          ))}
        </ul>
      )}
      <label className="flex flex-col gap-1 text-body">
        {t('note')}
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          rows={2}
          className="rounded-md border border-rule bg-surface px-3 py-2 text-body"
        />
      </label>
      <Button
        type="button"
        disabled={pending || items.length === 0}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await recordEquipmentCheck({
              runId,
              items: items.map((x) => ({ code: x.code, method: x.method, readingOk: x.readingOk })),
              note,
              // The phone's clock as it sends: the server checks it is within 2 minutes.
              deviceNow: new Date().toISOString(),
            });
            if (!r.ok) {
              setError(r.message);
              return;
            }
            setItems([]);
            setNote('');
            router.refresh();
          })
        }
      >
        {pending ? t('recording') : t('record')}
      </Button>
      {error && (
        <p role="alert" className="text-body text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
