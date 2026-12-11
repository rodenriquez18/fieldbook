'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { EXPERIMENT_OUTCOMES } from '@fieldbook/domain';
import { ActionButton } from '@/components/work/action-button';
import { proposeOutcome } from '@/lib/work/actions';

/** The operator proposes the outcome; a reviewer or expert confirms it (spec: Statuses). */
export function OutcomeForm({ runId, current }: { runId: string; current: string | null }) {
  const t = useTranslations('Work.run');
  const s = useTranslations('Status.outcome');
  const [value, setValue] = useState(current ?? '');
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">{t('outcomeHeading')}</legend>
        {EXPERIMENT_OUTCOMES.map((o) => (
          <label key={o} className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="radio"
              name="outcome"
              value={o}
              checked={value === o}
              onChange={() => setValue(o)}
              className="size-5 accent-accent"
            />
            {s(o)}
          </label>
        ))}
      </fieldset>
      {value && value !== current && (
        <ActionButton
          variant="secondary"
          label={t('proposeOutcome')}
          pendingLabel={t('saving')}
          run={() => proposeOutcome(runId, value)}
        />
      )}
      {current && value === current && (
        <p className="text-dense text-ink-muted">{t('proposed', { outcome: s(current) })}</p>
      )}
    </div>
  );
}
