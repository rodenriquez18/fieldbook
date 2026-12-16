import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import type { Tone } from '@/lib/status';
import { closeProgram, setRetentionPolicy } from '@/lib/storage/actions';
import { createClient } from '@/lib/supabase/server';
import { datafieldRoles } from '@/lib/work/staff';

interface Summary {
  files: number;
  bytes: number;
  copied: number;
  pending: number;
  failed: number;
  not_configured: number;
  restore_passed: number;
  restore_failed: number;
  archived: number;
}

const OUTCOME_TONE: Record<string, Tone> = {
  approved: 'info',
  deleted: 'ok',
  refused: 'warn',
  delete_failed: 'bad',
};

const size = (b: number) =>
  b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

/**
 * Storage for one program (spec: Storage and retention): the Google Drive copy of every original,
 * the retention policy (default never archive), and the archive log. Originals leave Supabase only
 * when all five checks pass; a refusal deletes nothing and appears here.
 */
export default async function StoragePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  if (roles.length === 0) notFound();
  const admin = roles.includes('admin');
  const t = await getTranslations('Storage');
  const format = await getFormatter();
  const supabase = await createClient();
  const [
    { data: program },
    { data: policy },
    { data: summary },
    { data: problems },
    { data: events },
  ] = await Promise.all([
    supabase
      .from('programs')
      .select('id, code, name, status, closed_at')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('retention_policies')
      .select('archive_after_days, updated_at')
      .eq('program_id', id)
      .maybeSingle(),
    supabase.rpc('program_storage_summary', { p_program: id }),
    supabase
      .from('file_copies')
      .select(
        'id, file_kind, storage_path, drive_status, drive_error, restore_status, restore_error',
      )
      .eq('program_id', id)
      .or('drive_status.in.(failed,not_configured),restore_status.eq.failed')
      .order('created_at')
      .limit(50),
    supabase
      .from('archive_events')
      .select('id, outcome, reasons, detail, created_at, file_copies ( storage_path )')
      .eq('program_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);
  if (!program) notFound();
  const s = (summary ?? {}) as Partial<Summary>;
  const n = (k: keyof Summary) => Number(s[k] ?? 0);
  const closed = program.status === 'closed';
  const days = policy?.archive_after_days ?? null;

  return (
    <>
      <PageHeader title={t('title', { code: program.code })} />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('intro')}</p>
        <Link
          prefetch={false}
          href={`/programs/${id}`}
          className="text-dense text-accent underline"
        >
          {t('back', { code: program.code })}
        </Link>

        <section aria-labelledby="copies" className="flex flex-col gap-3">
          <h2 id="copies" className="text-title font-semibold">
            {t('copiesTitle')}
          </h2>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="storage-summary">
            {(
              [
                ['files', String(n('files'))],
                ['size', size(n('bytes'))],
                ['copied', String(n('copied'))],
                ['pending', String(n('pending'))],
                ['failed', String(n('failed'))],
                ['notConfigured', String(n('not_configured'))],
                ['restoreFailed', String(n('restore_failed'))],
                ['archived', String(n('archived'))],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-md border border-rule bg-surface p-3">
                <dt className="text-dense text-ink-muted">{t(`summary.${k}`)}</dt>
                <dd className="text-title font-semibold tabular-nums" data-testid={`summary-${k}`}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          {n('not_configured') > 0 && (
            <p className="rounded-md border border-rule bg-surface p-3 text-dense text-ink-muted">
              {t('notConfiguredHelp')}
            </p>
          )}
          {(problems ?? []).length > 0 && (
            <>
              <h3 className="text-body font-semibold">{t('problemsTitle')}</h3>
              <ul className="flex flex-col gap-2" aria-label={t('problemsTitle')}>
                {(problems ?? []).map((f) => (
                  <li key={f.id} className="rounded-md border border-rule p-3 text-dense">
                    <span className="font-mono">{f.storage_path.split('/').pop()}</span> ·{' '}
                    {t(`kinds.${f.file_kind}`)}{' '}
                    <Badge
                      tone={
                        f.restore_status === 'failed' || f.drive_status === 'failed'
                          ? 'bad'
                          : 'warn'
                      }
                    >
                      {f.restore_status === 'failed'
                        ? t('restoreFailed')
                        : t(`drive.${f.drive_status}`)}
                    </Badge>
                    <p className="text-ink-muted">
                      {f.restore_status === 'failed' ? f.restore_error : f.drive_error} ·{' '}
                      {t('originalKept')}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="retention" className="flex flex-col gap-3">
          <h2 id="retention" className="text-title font-semibold">
            {t('retentionTitle')}
          </h2>
          <p className="text-dense text-ink-muted">{t('retentionHelp')}</p>
          <p className="text-body" data-testid="retention-policy">
            {days === null ? t('policyNever') : t('policyDays', { days })} ·{' '}
            {closed && program.closed_at
              ? t('closedOn', {
                  date: format.dateTime(new Date(program.closed_at), { dateStyle: 'medium' }),
                })
              : t('open')}
          </p>
          {admin && (
            <div className="flex flex-col gap-3">
              <ActionForm action={setRetentionPolicy} submitLabel={t('savePolicy')}>
                <Hidden values={{ programId: id }} />
                <TextInput
                  label={t('days')}
                  help={t('daysHelp')}
                  name="days"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={36500}
                  defaultValue={days ?? ''}
                />
              </ActionForm>
              {!closed && (
                <ActionForm action={closeProgram} submitLabel={t('close')}>
                  <Hidden values={{ programId: id }} />
                  <p className="text-dense text-ink-muted">{t('closeHelp')}</p>
                </ActionForm>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="log" className="flex flex-col gap-3">
          <h2 id="log" className="text-title font-semibold">
            {t('logTitle')}
          </h2>
          <p className="text-dense text-ink-muted">{t('logHelp')}</p>
          {(events ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noEvents')}</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label={t('logTitle')}>
              {(events ?? []).map((e) => (
                <li key={e.id} className="rounded-md border border-rule p-3 text-dense">
                  <Badge tone={OUTCOME_TONE[e.outcome] ?? 'neutral'}>
                    {t(`outcomes.${e.outcome}`)}
                  </Badge>{' '}
                  <span className="font-mono">{e.file_copies?.storage_path.split('/').pop()}</span>{' '}
                  ·{' '}
                  {format.dateTime(new Date(e.created_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  {e.reasons.length > 0 && (
                    <p className="text-ink-muted">
                      {e.reasons.map((r) => t(`reasons.${r}`)).join(' · ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
