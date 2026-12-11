'use client';

import { useTranslations } from 'next-intl';
import { ActionButton } from '@/components/work/action-button';
import { publishRelease } from '@/lib/work/actions';

export function PublishRelease({ releaseId }: { releaseId: string }) {
  const t = useTranslations('Work.release');
  return (
    <ActionButton
      label={t('lock')}
      pendingLabel={t('locking')}
      run={() => publishRelease(releaseId)}
    />
  );
}
