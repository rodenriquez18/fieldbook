'use client';

import { useTranslations } from 'next-intl';
import { ActionButton } from '@/components/work/action-button';
import { commitRun } from '@/lib/work/actions';

export function ActionButtonCommit({ runId }: { runId: string }) {
  const t = useTranslations('Work.run');
  return (
    <ActionButton label={t('commit')} pendingLabel={t('committing')} run={() => commitRun(runId)} />
  );
}
