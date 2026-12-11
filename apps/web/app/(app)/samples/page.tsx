import Link from 'next/link';
import { ScanLine } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

export default async function SamplesPage() {
  await requireActiveUser();
  const t = await getTranslations('Work.sample');
  const shell = await getTranslations('Shell.pages.samples');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: samples } = await supabase
    .from('samples')
    .select('id, code, status, storage_condition, runs ( programs ( program_type ) )')
    .order('code')
    .limit(200);
  return (
    <>
      <PageHeader
        title={shell('title')}
        actions={
          <Button asChild size="dense">
            <Link href="/scan">
              <ScanLine aria-hidden className="size-4" strokeWidth={1.5} />
              {t('scanLabel')}
            </Link>
          </Button>
        }
      />
      {(samples ?? []).length === 0 ? (
        <EmptyState>{shell('empty')}</EmptyState>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(samples ?? []).map((x) => (
              <li key={x.id}>
                <Link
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
        </div>
      )}
    </>
  );
}
