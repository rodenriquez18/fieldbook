import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Loading state shaped like a page header and a list (spec: Interface design > designed loading
 * states; design.md: skeletons, not spinners). Used by list pages only: detail pages render on the
 * server in one go, so a record that's missing or not yours still answers 404 (QA-001), which
 * streaming would turn into a 200.
 */
export async function PageSkeleton({ rows = 5 }: { rows?: number }) {
  const t = await getTranslations('States');
  return (
    <div role="status" aria-live="polite" className="flex flex-col">
      <span className="sr-only">{t('loading')}</span>
      <div className="border-b border-rule px-4 py-5 md:px-8">
        <Skeleton className="h-8 w-64 max-w-full" />
      </div>
      <div className="flex max-w-[960px] flex-col gap-3 px-4 py-6 md:px-8">
        <Skeleton className="h-5 w-full max-w-[560px]" />
        <div className="mt-3 flex flex-col gap-2">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
