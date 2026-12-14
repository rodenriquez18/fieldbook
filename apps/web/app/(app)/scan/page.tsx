import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Scanner } from './scanner';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/** Scan a sample label (spec: Samples > every observation starts by scanning the label). */
export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<{ expect?: string }>;
}) {
  await requireActiveUser();
  const t = await getTranslations('Work.scan');
  const { expect } = await searchParams;
  // The sample a task expects (QA-008): read as the user, so another company's id shows nothing.
  const expected =
    expect && /^[0-9a-f-]{36}$/.test(expect)
      ? (
          await (
            await createClient()
          )
            .from('samples')
            .select('id, code')
            .eq('id', expect)
            .maybeSingle()
        ).data
      : null;
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="max-w-[720px] px-4 py-6 md:px-8">
        <Scanner expected={expected} />
      </div>
    </>
  );
}
