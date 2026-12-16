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
  params = {},
}: {
  path: string;
  page: number;
  hasNext: boolean;
  /** Other query params to keep, such as the sort. */
  params?: Record<string, string>;
}) {
  if (page === 1 && !hasNext) return null;
  const t = await getTranslations('Shell.pager');
  const href = (n: number) => {
    const q = new URLSearchParams({ ...params, ...(n === 1 ? {} : { page: String(n) }) });
    return q.size ? `${path}?${q.toString()}` : path;
  };
  return (
    <nav
      aria-label={t('label')}
      className="flex items-center justify-between gap-4 pt-4 text-dense"
    >
      {page > 1 ? (
        <Link prefetch={false} href={href(page - 1)} className="text-accent underline">
          {t('previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-ink-muted">{t('page', { page })}</span>
      {hasNext ? (
        <Link prefetch={false} href={href(page + 1)} className="text-accent underline">
          {t('next')}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
