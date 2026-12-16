import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { PAGE_SIZE, Pager, pageFrom } from '@/components/shell/pager';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/** Review queue (spec: Review, stage 2): runs waiting for data review or expert sign-off, by risk. */
export default async function ReviewQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await requireActiveUser();
  const page = pageFrom((await searchParams).page);
  const t = await getTranslations('Work.review');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: runs } = await supabase
    .from('runs')
    .select(
      'id, code, expert_status, quality_status, programs ( code, program_type ), assignments ( organizations ( code ) ), flags ( risk_weight )',
    )
    .or('quality_status.eq.pending_review,expert_status.eq.pending');
  // Runs the company's supervisor hasn't sent yet are listed but can't be reviewed (option A).
  const { data: holds } = await supabase
    .from('supervisor_holds')
    .select('run_id')
    .neq('status', 'released');
  const held = new Set((holds ?? []).map((h) => h.run_id));
  const queue = (runs ?? [])
    .map((r) => ({ ...r, risk: r.flags.reduce((n, f) => n + f.risk_weight, 0) }))
    .sort((a, b) => b.risk - a.risk || (a.code ?? '').localeCompare(b.code ?? ''));
  // Ordered by risk across the whole queue, then shown a page at a time.
  const shown = queue.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const hasNext = queue.length > page * PAGE_SIZE;
  return (
    <>
      <PageHeader title={t('title')} />
      {queue.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {shown.map((r) => (
              <li key={r.id}>
                <Link
                  prefetch={false}
                  href={`/review/${r.id}`}
                  className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                >
                  <span className="text-body">
                    {r.programs?.code} · {r.code} · {r.assignments?.organizations?.code}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={held.has(r.id) ? 'neutral' : 'info'}>
                      {held.has(r.id)
                        ? t('stageSupervisor')
                        : r.expert_status === 'pending'
                          ? t('stageExpert')
                          : t('stageData')}
                    </Badge>
                    <Badge tone={r.risk > 0 ? 'warn' : 'neutral'}>
                      {t('risk', { risk: r.risk, flags: r.flags.length })}
                    </Badge>
                    {r.programs?.program_type === 'synthetic' && (
                      <SyntheticMarker label={s('synthetic')} />
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager path="/review" page={page} hasNext={hasNext} />
        </div>
      )}
    </>
  );
}
