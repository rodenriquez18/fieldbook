import Link from 'next/link';
import { ScanLine } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { TaskList } from '@/components/work/task-list';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isManufacturer, loadTasks } from '@/lib/work/tasks';

/** Today's work (spec: Operator experience > Home screen). Staff see their review queue counts. */
export default async function TodayPage() {
  const user = await requireActiveUser();
  const t = await getTranslations('Work.today');
  const shell = await getTranslations('Shell.pages.today');

  if (!isManufacturer(user)) {
    const supabase = await createClient();
    const [{ count: review }, { count: expert }] = await Promise.all([
      supabase
        .from('runs')
        .select('id', { count: 'exact', head: true })
        .eq('quality_status', 'pending_review')
        .neq('expert_status', 'pending'),
      supabase
        .from('runs')
        .select('id', { count: 'exact', head: true })
        .eq('expert_status', 'pending'),
    ]);
    return (
      <>
        <PageHeader title={shell('title')} />
        <div className="flex max-w-[960px] flex-col gap-6 px-4 py-6 md:px-8">
          <dl className="grid grid-cols-2 gap-3 md:max-w-[480px]">
            <Count label={t('awaitingReview')} value={review ?? 0} />
            <Count label={t('awaitingExpert')} value={expert ?? 0} />
          </dl>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/review">{t('openReview')}</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/programs">{t('openPrograms')}</Link>
            </Button>
          </div>
        </div>
      </>
    );
  }

  const summary = await loadTasks(user);
  const shellT = await getTranslations('Shell');
  return (
    <>
      <PageHeader title={shell('title')} />
      <div className="flex max-w-[960px] flex-col gap-6 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-3 gap-3">
          <Count label={t('dueToday')} value={summary.dueToday} />
          <Count label={t('overdue')} value={summary.overdue} />
          <Count label={t('needsCorrection')} value={summary.needsCorrection} />
        </dl>
        <Button asChild block>
          <Link href="/scan">
            <ScanLine aria-hidden className="size-5" strokeWidth={1.5} />
            {t('scan')}
          </Link>
        </Button>
        <section aria-labelledby="tasks" className="flex flex-col gap-3">
          <h2 id="tasks" className="text-title font-semibold">
            {t('tasks')}
          </h2>
          <TaskList tasks={summary.tasks} />
        </section>
        <Link href="/guide" className="text-dense text-accent underline">
          {shellT('guideLink')}
        </Link>
      </div>
    </>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-3">
      <dt className="text-dense text-ink-muted">{label}</dt>
      <dd className="font-mono text-count font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
