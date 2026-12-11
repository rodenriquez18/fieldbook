'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ActionButton } from '@/components/work/action-button';
import { acceptAgreement } from '@/lib/work/actions';

export function AcceptAgreement({ agreementId }: { agreementId: string }) {
  const t = useTranslations('Work.agreement');
  const [checked, setChecked] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <label className="flex min-h-11 items-center gap-3 text-body">
        <input
          type="checkbox"
          className="size-5 accent-accent"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        {t('confirm')}
      </label>
      {checked && (
        <ActionButton
          label={t('accept')}
          pendingLabel={t('accepting')}
          run={() => acceptAgreement(agreementId)}
        />
      )}
    </div>
  );
}
