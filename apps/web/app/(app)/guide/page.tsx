import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { requireActiveUser } from '@/lib/auth/session';

const SECTIONS = [
  { key: 'start', steps: 4 },
  { key: 'daily', steps: 3 },
  { key: 'production', steps: 4 },
  { key: 'labels', steps: 3 },
  { key: 'observations', steps: 5 },
  { key: 'signal', steps: 3 },
  { key: 'checks', steps: 4 },
  { key: 'safety', steps: 3 },
  { key: 'money', steps: 3 },
] as const;

/**
 * Operator onboarding guide (spec: Build plan M15 > operator onboarding guide). How a manufacturer
 * works in Fieldbook, step by step, using the names of the real buttons and screens. Product
 * behaviour only: nothing here states business terms, which live in each agreement.
 */
export default async function GuidePage() {
  await requireActiveUser();
  const t = await getTranslations('Guide');
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[720px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-body">{t('intro')}</p>
        <nav aria-label={t('contents')}>
          <ol className="flex list-decimal flex-col pl-6 text-body">
            {SECTIONS.map((s) => (
              <li key={s.key}>
                <Link prefetch={false} href={`#${s.key}`} className="text-accent underline">
                  {t(`${s.key}.title`)}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        {SECTIONS.map((s) => (
          <section key={s.key} aria-labelledby={s.key} className="flex scroll-mt-4 flex-col gap-3">
            <h2 id={s.key} className="text-title font-semibold">
              {t(`${s.key}.title`)}
            </h2>
            <ol className="flex list-decimal flex-col gap-2 pl-6 text-body">
              {Array.from({ length: s.steps }, (_, i) => (
                <li key={i}>{t(`${s.key}.s${i + 1}`)}</li>
              ))}
            </ol>
          </section>
        ))}
        <p className="text-dense text-ink-muted">{t('help')}</p>
      </div>
    </>
  );
}
