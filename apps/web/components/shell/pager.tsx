import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export { PAGE_SIZE, pageFrom } from '@/lib/paging';

/**
 * Previous / next links for paged lists (spec: Storage > Performance: lists are paged).
 * `hasNext` comes from fetching one row more than a page.
 */
export async function Pager({
  path,
  page,
  hasNext,
}: {
  path: string;
  page: number;
  hasNext: boolean;
}) {
  if (page === 1 && !hasNext) return null;
  const t = await getTranslations('Shell.pager');
  const href = (n: number) => (n === 1 ? path : `${path}?page=${n}`);
  return (
    <nav
      aria-label={t('label')}
      className="flex items-center justify-between gap-4 pt-4 text-dense"
    >
      {page > 1 ? (
        <Link href={href(page - 1)} className="text-accent underline">
          {t('previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-ink-muted">{t('page', { page })}</span>
      {hasNext ? (
        <Link href={href(page + 1)} className="text-accent underline">
          {t('next')}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
