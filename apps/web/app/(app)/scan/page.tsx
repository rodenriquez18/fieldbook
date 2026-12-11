import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Scanner } from './scanner';
import { requireActiveUser } from '@/lib/auth/session';

/** Scan a sample label (spec: Samples > every observation starts by scanning the label). */
export default async function ScanPage() {
  await requireActiveUser();
  const t = await getTranslations('Work.scan');
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="max-w-[720px] px-4 py-6 md:px-8">
        <Scanner />
      </div>
    </>
  );
}
