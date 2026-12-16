import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextArea, TextInput } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import { createClient } from '@/lib/supabase/server';
import {
  releaseToTenkara,
  resendToSupervisor,
  returnToOperator,
} from '@/lib/work/supervisor-actions';

/**
 * The supervisor step on a run (Rod: option A). Lists the run's submissions that went to the
 * supervisor. A supervisor or owner sends each to Tenkara or returns it with a note (values are
 * fixed with the usual "Correct" forms on the page, which keep a reason); whoever records on the
 * run sends a returned one back. Nothing shows when the program has no supervisor step.
 */
export async function SupervisorCheck({
  runId,
  canCheck,
  canRecord,
}: {
  runId: string;
  canCheck: boolean;
  canRecord: boolean;
}) {
  const supabase = await createClient();
  const { data: holds } = await supabase
    .from('supervisor_holds')
    .select(
      'id, kind, status, note, submitted_at, decided_at, observations ( id, kind, day_offset, sample_id, samples ( code ) )',
    )
    .eq('run_id', runId)
    .order('submitted_at');
  if (!holds || holds.length === 0) return null;
  const t = await getTranslations('Work.supervisor');
  const format = await getFormatter();
  const open = holds.filter((h) => h.status !== 'released').length;
  const tone = { with_supervisor: 'info', returned: 'warn', released: 'ok' } as const;
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section aria-labelledby="supervisor-check" className="flex flex-col gap-3">
      <h2 id="supervisor-check" className="text-title font-semibold">
        {t('title')}
      </h2>
      <p className="text-dense text-ink-muted">
        {open > 0 ? t('waiting', { count: open }) : t('allSent')}
      </p>
      <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
        {holds.map((h) => {
          const o = h.observations;
          const what =
            h.kind === 'production'
              ? t('production')
              : o?.kind === 'scheduled'
                ? t('observation', { sample: o?.samples?.code ?? '', day: o?.day_offset ?? 0 })
                : t('unscheduled', { sample: o?.samples?.code ?? '' });
          return (
            <li key={h.id} className="flex flex-col gap-3 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body">
                  {o?.sample_id ? (
                    <Link
                      prefetch={false}
                      className="text-accent underline"
                      href={`/samples/${o.sample_id}`}
                    >
                      {what}
                    </Link>
                  ) : (
                    what
                  )}
                </span>
                <Badge tone={tone[h.status]}>{t(`status.${h.status}`)}</Badge>
              </div>
              <p className="text-dense text-ink-muted">
                {t('submitted', { time: when(h.submitted_at) })}
                {h.decided_at && h.status !== 'with_supervisor'
                  ? ` · ${t(`decided.${h.status}`, { time: when(h.decided_at) })}`
                  : ''}
              </p>
              {h.note && (
                <p
                  className={
                    h.status === 'returned'
                      ? 'rounded-md border border-warn bg-warn-tint p-3 text-body'
                      : 'text-body'
                  }
                >
                  {t(`note.${h.status}`, { note: h.note })}
                </p>
              )}
              {canCheck && h.status === 'with_supervisor' && (
                <div className="grid gap-4 md:grid-cols-2">
                  <ActionForm
                    action={releaseToTenkara}
                    submitLabel={t('release')}
                    variant="primary"
                  >
                    <Hidden values={{ holdId: h.id, runId }} />
                    <TextInput label={t('releaseNote', { what })} name="note" />
                  </ActionForm>
                  <ActionForm action={returnToOperator} submitLabel={t('return')}>
                    <Hidden values={{ holdId: h.id, runId }} />
                    <TextArea label={t('returnNote', { what })} name="note" required />
                  </ActionForm>
                </div>
              )}
              {canRecord && h.status === 'returned' && (
                <ActionForm action={resendToSupervisor} submitLabel={t('resend', { what })}>
                  <Hidden values={{ holdId: h.id, runId }} />
                  <p className="text-dense text-ink-muted">{t('resendHelp')}</p>
                </ActionForm>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
