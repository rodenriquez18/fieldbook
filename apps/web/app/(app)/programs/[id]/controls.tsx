'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ActionButton } from '@/components/work/action-button';
import { createRelease, simulateDays } from '@/lib/work/actions';

/** SYNTHETIC ONLY: move a demo run's clock forward (refused by the database for real programs). */
export function SimulateDays({ runId }: { runId: string }) {
  const t = useTranslations('Work.program');
  const router = useRouter();
  const [days, setDays] = useState(7);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1 text-dense">
        <span className="sr-only">{t('days')}</span>
        <input
          type="number"
          min={1}
          max={60}
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="h-12 w-16 rounded-sm border border-rule-strong bg-surface px-2 text-body lg:h-11"
          aria-label={t('days')}
        />
      </label>
      <Button
        type="button"
        size="dense"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await simulateDays(runId, days);
            if (r.ok) {
              setError(null);
              router.refresh();
            } else setError(r.message);
          })
        }
      >
        {t('simulate')}
      </Button>
      {error && <span className="text-dense text-bad">{error}</span>}
    </span>
  );
}

export function BuildRelease({ programId, version }: { programId: string; version: string }) {
  const t = useTranslations('Work.program');
  const router = useRouter();
  return (
    <ActionButton
      variant="secondary"
      label={t('buildRelease', { version })}
      pendingLabel={t('building')}
      run={async () => {
        const r = await createRelease(programId, version);
        if (r.ok) router.push(`/releases/${r.data}`);
        return r;
      }}
    />
  );
}
