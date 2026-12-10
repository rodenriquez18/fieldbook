import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';

export default async function Page() {
  const t = await getTranslations('Shell.pages.samples');
  return (
    <>
      <PageHeader title={t('title')} />
      <EmptyState>{t('empty')}</EmptyState>
    </>
  );
}
