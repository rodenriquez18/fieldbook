'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { ActionButton } from '@/components/work/action-button';
import { acceptAgreement } from '@/lib/work/actions';

/**
 * Clickwrap (spec: Signing): tick "I agree", type full name and job title. The fingerprint of the
 * text on screen goes with it, so the database records exactly which version was accepted.
 */
export function AcceptAgreement({
  agreementId,
  termsSha256,
}: {
  agreementId: string;
  termsSha256: string;
}) {
  const t = useTranslations('Work.agreement');
  const [checked, setChecked] = useState(false);
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const ready = checked && fullName.trim().length >= 2 && jobTitle.trim().length >= 2;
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
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label={t('fullName')}
          name="fullName"
          autoComplete="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
        <Field
          label={t('jobTitle')}
          name="jobTitle"
          autoComplete="organization-title"
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
        />
      </div>
      {ready && (
        <ActionButton
          label={t('accept')}
          pendingLabel={t('accepting')}
          run={() => acceptAgreement({ agreementId, fullName, jobTitle, termsSha256 })}
        />
      )}
    </div>
  );
}
