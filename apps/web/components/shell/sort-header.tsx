import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { nextSort, sortParam, type Sort } from '@/lib/sorting';
import { cn } from '@/lib/cn';

/**
 * A sortable column header (design.md: sorting is shown in the header). A link, so it works
 * without JavaScript, keeps other query params, and announces the current order with aria-sort.
 */
export function SortHeader<K extends string>({
  label,
  column,
  sort,
  path,
  params = {},
  numeric = false,
}: {
  label: string;
  column: K;
  sort: Sort<K>;
  path: string;
  params?: Record<string, string>;
  numeric?: boolean;
}) {
  const active = sort.key === column;
  const query = new URLSearchParams({ ...params, sort: sortParam(nextSort(sort, column)) });
  const Icon = !active ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      className={cn('px-3 py-2 font-medium', numeric && 'text-right')}
    >
      <Link
        prefetch={false}
        href={`${path}?${query.toString()}`}
        scroll={false}
        className={cn(
          'inline-flex min-h-11 items-center gap-1 hover:text-ink lg:min-h-10',
          active ? 'text-ink' : 'text-ink-muted',
        )}
      >
        {label}
        <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
      </Link>
    </th>
  );
}
