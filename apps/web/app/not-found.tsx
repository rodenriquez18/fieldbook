import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/**
 * Not found (also shown when a record exists but isn't yours: Fieldbook never says which, so it
 * can't be used to discover other companies' records, QA-001).
 */
export default async function NotFound() {
  const t = await getTranslations('States');
  return (
    <main className="flex max-w-[640px] flex-col gap-4 px-4 py-10 md:px-8">
      <h1 className="text-page font-semibold">{t('notFoundTitle')}</h1>
      <p className="text-body">{t('notFoundBody')}</p>
      <Link prefetch={false} href="/today" className="text-body text-accent underline">
        {t('home')}
      </Link>
    </main>
  );
}
