import Link from 'next/link';
import { ScanLine } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { PAGE_SIZE, Pager, pageFrom } from '@/components/shell/pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { sortFrom, sortParam } from '@/lib/sorting';
import { SortHeader } from '@/components/shell/sort-header';

const SORT = ['code', 'status', 'storage', 'created'] as const;
const COLUMN = {
  code: 'code',
  status: 'status',
  storage: 'storage_condition',
  created: 'created_at',
};

export default async function SamplesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[]; sort?: string | string[] }>;
}) {
  await requireActiveUser();
  const query = await searchParams;
  const page = pageFrom(query.page);
  const sort = sortFrom(query.sort, SORT, { key: 'code', desc: false });
  const keep = sort.key === 'code' && !sort.desc ? {} : { sort: sortParam(sort) };
  const format = await getFormatter();
  const t = await getTranslations('Work.sample');
  const shell = await getTranslations('Shell.pages.samples');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  // One row more than a page tells whether there is a next page.
  const { data: rows } = await supabase
    .from('samples')
    .select('id, code, status, storage_condition, created_at, runs ( programs ( program_type ) )')
    .order(COLUMN[sort.key], { ascending: !sort.desc })
    .order('code')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const samples = (rows ?? []).slice(0, PAGE_SIZE);
  const hasNext = (rows ?? []).length > PAGE_SIZE;
  return (
    <>
      <PageHeader
        title={shell('title')}
        actions={
          <Button asChild size="dense">
            <Link prefetch={false} href="/scan">
              <ScanLine aria-hidden className="size-4" strokeWidth={1.5} />
              {t('scanLabel')}
            </Link>
          </Button>
        }
      />
      {samples.length === 0 && page === 1 ? (
        <EmptyState>{shell('empty')}</EmptyState>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface lg:hidden">
            {samples.map((x) => (
              <li key={x.id}>
                <Link
                  prefetch={false}
                  href={`/samples/${x.id}`}
                  className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                >
                  <span className="flex flex-col">
                    <span className="font-mono text-body">{x.code}</span>
                    <span className="text-dense text-ink-muted">{x.storage_condition}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={x.status === 'active' ? 'ok' : 'warn'}>
                      {t(`statuses.${x.status}`)}
                    </Badge>
                    {x.runs?.programs?.program_type !== 'real' && (
                      <SyntheticMarker label={s('synthetic')} />
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-md border border-rule bg-surface lg:block">
            <table className="w-full text-left text-dense">
              <thead className="sticky top-0 border-b border-rule-strong bg-surface-sunken">
                <tr>
                  {SORT.map((k) => (
                    <SortHeader
                      key={k}
                      label={t(`columns.${k}`)}
                      column={k}
                      sort={sort}
                      path="/samples"
                    />
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {samples.map((x) => (
                  <tr key={x.id} className="h-10 hover:bg-accent-tint/40">
                    <td className="px-3 py-1">
                      <Link
                        prefetch={false}
                        href={`/samples/${x.id}`}
                        className="font-mono text-accent underline"
                      >
                        {x.code}
                      </Link>{' '}
                      {x.runs?.programs?.program_type !== 'real' && (
                        <SyntheticMarker label={s('synthetic')} />
                      )}
                    </td>
                    <td className="px-3 py-1">
                      <Badge tone={x.status === 'active' ? 'ok' : 'warn'}>
                        {t(`statuses.${x.status}`)}
                      </Badge>
                    </td>
                    <td className="px-3 py-1">{x.storage_condition}</td>
                    <td className="px-3 py-1 tabular-nums">
                      {format.dateTime(new Date(x.created_at), { dateStyle: 'medium' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager path="/samples" page={page} hasNext={hasNext} params={keep} />
        </div>
      )}
    </>
  );
}
