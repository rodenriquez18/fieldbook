import Link from 'next/link';
import { ScanLine } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { TaskList } from '@/components/work/task-list';
import { requireActiveUser } from '@/lib/auth/session';
import { formatMoney } from '@/lib/payments/money';
import { createClient } from '@/lib/supabase/server';
import { isManufacturer, loadTasks } from '@/lib/work/tasks';
import { InboxList } from '@/components/work/inbox-list';
import { loadInbox } from '@/lib/work/inbox';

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
              <Link prefetch={false} href="/review">
                {t('openReview')}
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link prefetch={false} href="/programs">
                {t('openPrograms')}
              </Link>
            </Button>
          </div>
        </div>
      </>
    );
  }

  const summary = await loadTasks(user);
  const shellT = await getTranslations('Shell');
  // Earnings (spec: Home screen): company owners, and operators if the owner allows it. RLS on the
  // ledger decides; real programs only (synthetic money is simulated and shown on its program).
  const supabase = await createClient();
  const [{ data: earnings }, { data: contacts }] = await Promise.all([
    supabase.from('earnings_by_organization').select('currency, earned_minor, payable_minor'),
    // The program manager Tenkara assigned to each of this company's programs (decision 0006).
    supabase.rpc('my_program_managers'),
  ]);
  const inbox = await loadInbox(user.id, 5);
  const unread = inbox.filter((i) => i.unread);
  // Compliance documents that need renewing (managers only; decision 0006).
  const managed = user.memberships.find(
    (m) =>
      m.organizationKind === 'manufacturer' &&
      (m.roles.includes('company_owner') || m.roles.includes('supervisor')),
  );
  const { data: docStatus } = managed
    ? await supabase.rpc('company_document_status', { p_org: managed.organizationId })
    : { data: [] };
  const renew = (docStatus ?? []).filter(
    (d) => !d.superseded && (d.status === 'expired' || d.status === 'expiring'),
  ).length;
  const comp = await getTranslations('Compliance');
  // SOPs whose latest version this person hasn't acknowledged yet (decision 0006).
  const [{ data: sops }, { data: sopAcks }] = await Promise.all([
    supabase.from('sops').select('id, code, version').not('received_at', 'is', null),
    supabase.from('sop_acknowledgements').select('sop_id').eq('user_id', user.id),
  ]);
  const newest = new Map<string, { id: string; version: number }>();
  for (const s of sops ?? [])
    if ((newest.get(s.code)?.version ?? 0) < s.version) newest.set(s.code, s);
  const acked = new Set((sopAcks ?? []).map((a) => a.sop_id));
  const sopsToRead = [...newest.values()].filter((s) => !acked.has(s.id)).length;
  const sopT = await getTranslations('Sops');
  const shown = (earnings ?? []).filter(
    (e) => (e.earned_minor ?? 0) !== 0 || (e.payable_minor ?? 0) !== 0,
  );
  return (
    <>
      <PageHeader title={shell('title')} />
      <div className="flex max-w-[960px] flex-col gap-6 px-4 py-6 md:px-8">
        {unread.length > 0 && (
          <section aria-labelledby="inbox" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="inbox" className="text-body font-semibold">
                {t('inbox', { count: unread.length })}
              </h2>
              <Link prefetch={false} href="/inbox" className="text-dense text-accent underline">
                {t('inboxAll')}
              </Link>
            </div>
            <InboxList items={unread} />
          </section>
        )}
        {renew > 0 && (
          <Link
            prefetch={false}
            href="/compliance"
            className="rounded-md border border-warn bg-warn-tint px-4 py-3 text-body font-medium text-warn underline"
          >
            {comp('homeWarning', { count: renew })}
          </Link>
        )}
        {sopsToRead > 0 && (
          <Link
            prefetch={false}
            href="/sops"
            className="rounded-md border border-info bg-info-tint px-4 py-3 text-body font-medium text-accent underline"
          >
            {sopT('homeToRead', { count: sopsToRead })}
          </Link>
        )}
        <dl className="grid grid-cols-3 gap-3">
          <Count label={t('dueToday')} value={summary.dueToday} />
          <Count label={t('overdue')} value={summary.overdue} />
          <Count label={t('needsCorrection')} value={summary.needsCorrection} />
        </dl>
        {shown.length > 0 && (
          <section
            aria-labelledby="earnings"
            className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
          >
            <h2 id="earnings" className="text-title font-semibold">
              {t('earningsTitle')}
            </h2>
            <dl className="grid grid-cols-2 gap-3">
              {shown.map((e) => (
                <div key={e.currency} className="contents">
                  <div>
                    <dt className="text-dense text-ink-muted">{t('earned')}</dt>
                    <dd className="text-title font-semibold tabular-nums">
                      {formatMoney(e.earned_minor ?? 0, e.currency ?? 'USD')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-dense text-ink-muted">{t('payable')}</dt>
                    <dd className="text-title font-semibold tabular-nums">
                      {formatMoney(e.payable_minor ?? 0, e.currency ?? 'USD')}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
            <Link
              prefetch={false}
              href="/company/payments"
              className="text-dense text-accent underline"
            >
              {t('earningsLink')}
            </Link>
          </section>
        )}
        <Button asChild block>
          <Link prefetch={false} href="/scan">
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
        {(contacts ?? []).length > 0 && (
          <section
            aria-labelledby="contacts"
            className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
          >
            <h2 id="contacts" className="text-body font-semibold">
              {t('contacts')}
            </h2>
            <ul className="flex flex-col gap-1">
              {(contacts ?? []).map((c) => (
                <li key={c.assignment_id} className="text-body">
                  <span className="font-mono text-dense text-ink-muted">{c.program_code}</span>{' '}
                  {c.manager_name || c.manager_email} ·{' '}
                  <a className="text-accent underline" href={`mailto:${c.manager_email}`}>
                    {c.manager_email}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Link prefetch={false} href="/materials" className="text-dense text-accent underline">
          {t('materials')}
        </Link>
        <Link prefetch={false} href="/guide" className="text-dense text-accent underline">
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
