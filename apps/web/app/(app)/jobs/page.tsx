import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import { retryJob } from '@/lib/jobs/actions';
import type { Tone } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';

const TONE: Record<string, Tone> = {
  queued: 'neutral',
  running: 'info',
  failed: 'warn',
  dead: 'bad',
  succeeded: 'ok',
};

/**
 * Background jobs for admins (spec: Architecture and background jobs: "a manual retry button in
 * the admin view, plus a list of stuck and failed jobs"). Payloads are not shown: they may hold
 * record IDs only, but there is nothing an admin needs from them here.
 */
export default async function JobsPage() {
  const user = await requireActiveUser();
  if (!isDatafieldAdmin(user)) notFound();
  const t = await getTranslations('Jobs');
  const format = await getFormatter();
  const supabase = await createClient();
  const now = new Date();
  const delayedBefore = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const cols =
    'id, type, status, attempts, max_attempts, last_error, run_after, locked_until, updated_at';
  const [{ data: dead }, { data: failing }, { data: stuck }, { data: delayed }, ...counts] =
    await Promise.all([
      supabase
        .from('jobs')
        .select(cols)
        .eq('status', 'dead')
        .order('updated_at', { ascending: false })
        .limit(50),
      supabase
        .from('jobs')
        .select(cols)
        .eq('status', 'failed')
        .order('updated_at', { ascending: false })
        .limit(50),
      supabase
        .from('jobs')
        .select(cols)
        .eq('status', 'running')
        .lt('locked_until', now.toISOString())
        .limit(50),
      supabase
        .from('jobs')
        .select(cols)
        .eq('status', 'queued')
        .lt('run_after', delayedBefore)
        .order('run_after')
        .limit(50),
      ...(['queued', 'running', 'failed', 'dead'] as const).map((s) =>
        supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('status', s),
      ),
    ]);
  const [queued, running, failed, deadCount] = counts.map((c) => c.count ?? 0);
  const when = (d: string) =>
    format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });
  type Row = NonNullable<typeof dead>[number];

  const list = (key: string, rows: Row[] | null, retry: boolean) => (
    <section aria-labelledby={key} className="flex flex-col gap-3">
      <h2 id={key} className="text-title font-semibold">
        {t(`${key}.title`)}
      </h2>
      <p className="text-dense text-ink-muted">{t(`${key}.help`)}</p>
      {(rows ?? []).length === 0 ? (
        <p className="text-body text-ink-muted">{t('none')}</p>
      ) : (
        <ul
          className="divide-y divide-rule rounded-md border border-rule bg-surface"
          aria-label={t(`${key}.title`)}
        >
          {(rows ?? []).map((j) => (
            <li key={j.id} className="flex flex-col gap-2 px-4 py-3 text-dense">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{j.type}</span>
                <Badge tone={TONE[j.status] ?? 'neutral'}>{t(`status.${j.status}`)}</Badge>
                <span className="text-ink-muted">
                  {t('attempts', { n: j.attempts, max: j.max_attempts })} · {when(j.updated_at)}
                </span>
              </div>
              {j.last_error && (
                <p className="break-words font-mono text-caption text-bad">
                  {j.last_error.slice(0, 300)}
                </p>
              )}
              {retry && (
                <ActionForm action={retryJob} submitLabel={t('retry')}>
                  <Hidden values={{ jobId: j.id }} />
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('intro')}</p>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="job-counts">
          {(
            [
              ['queued', queued],
              ['running', running],
              ['failed', failed],
              ['dead', deadCount],
            ] as const
          ).map(([k, n]) => (
            <div key={k} className="rounded-md border border-rule bg-surface p-3">
              <dt className="text-dense text-ink-muted">{t(`status.${k}`)}</dt>
              <dd className="text-title font-semibold tabular-nums" data-testid={`count-${k}`}>
                {n}
              </dd>
            </div>
          ))}
        </dl>
        {list('dead', dead, true)}
        {list('stuck', stuck, false)}
        {list('failing', failing, false)}
        {list('delayed', delayed, false)}
      </div>
    </>
  );
}
