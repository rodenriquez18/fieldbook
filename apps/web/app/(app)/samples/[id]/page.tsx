import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { observationDisplayStatus } from '@fieldbook/domain';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ObservationForm, type ObservationVariable } from './observation-form';
import { requireActiveUser } from '@/lib/auth/session';
import type { Tone } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';

const STATUS_TONE: Record<string, Tone> = {
  upcoming: 'neutral',
  due: 'info',
  overdue: 'warn',
  submitted: 'info',
  needs_correction: 'warn',
  verified: 'ok',
  missed: 'bad',
  not_applicable: 'neutral',
};

/**
 * A sample: its schedule, and the observation form once the label has been scanned in this visit
 * (spec: every observation starts by scanning the sample; ?scan= is set only by the scan screen,
 * and the database records how it was scanned).
 */
export default async function SamplePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ scan?: string }>;
}) {
  const { id } = await params;
  const { scan } = await searchParams;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.sample');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: sample } = await supabase
    .from('samples')
    .select(
      'id, code, status, storage_condition, run_id, runs ( id, code, protocol_version_id, programs ( code, program_type ), protocol_versions ( photo_protocol ) )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!sample) notFound();
  const synthetic = sample.runs?.programs?.program_type !== 'real';
  const [{ data: observations }, { data: variables }] = await Promise.all([
    supabase
      .from('observations')
      .select(
        'id, kind, day_offset, status, window_start, window_end, late_until, submitted_at, received_at, late, observation_templates ( variable_keys, photo_required )',
      )
      .eq('sample_id', id)
      .order('day_offset', { nullsFirst: false })
      .order('submitted_at'),
    supabase
      .from('variables')
      .select(
        'key, name, data_type, unit, expected_min, expected_max, hard_min, hard_max, sort_order',
      )
      .eq('protocol_version_id', sample.runs?.protocol_version_id ?? '')
      .eq('stage', 'observation')
      .order('sort_order'),
  ]);
  const now = new Date();
  const scanMethod = scan === 'camera' || scan === 'typed' ? scan : null;
  const open = (observations ?? []).find((o) => {
    if (o.kind !== 'scheduled') return false;
    const st = observationDisplayStatus(
      {
        status: o.status,
        windowStart: o.window_start,
        windowEnd: o.window_end,
        lateUntil: o.late_until,
      },
      now,
    );
    return st === 'due' || st === 'overdue' || st === 'needs_correction';
  });
  const formVars: ObservationVariable[] = (variables ?? [])
    .filter(
      (v) =>
        v.data_type !== 'photo' &&
        (open?.observation_templates?.variable_keys ?? []).includes(v.key),
    )
    .map((v) => ({
      key: v.key,
      name: v.name,
      dataType: v.data_type,
      unit: v.unit,
      expectedMin: v.expected_min,
      expectedMax: v.expected_max,
      hardMin: v.hard_min,
      hardMax: v.hard_max,
    }));
  const canRecord = user.memberships.some(
    (m) =>
      m.organizationKind === 'manufacturer' &&
      (m.roles.includes('operator') ||
        m.roles.includes('supervisor') ||
        m.roles.includes('company_owner')),
  );

  return (
    <>
      <PageHeader
        title={sample.code}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <div>
            <dt className="text-dense text-ink-muted">{t('run')}</dt>
            <dd className="text-body">
              <Link className="text-accent underline" href={`/runs/${sample.run_id}`}>
                {sample.runs?.programs?.code} · {sample.runs?.code}
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('storage')}</dt>
            <dd className="text-body">{sample.storage_condition}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('status')}</dt>
            <dd>
              <Badge tone={sample.status === 'active' ? 'ok' : 'warn'}>
                {t(`statuses.${sample.status}`)}
              </Badge>
            </dd>
          </div>
        </dl>

        {sample.status === 'awaiting_label' && (
          <section className="flex flex-col gap-3 rounded-md border border-warn bg-warn-tint p-4">
            <p className="text-body">{t('labelFirst')}</p>
            <div className="flex flex-wrap gap-3">
              <a
                className="inline-flex h-12 items-center rounded-sm border border-rule-strong bg-surface px-5 text-body font-medium"
                href={`/runs/${sample.run_id}/labels`}
              >
                {t('printLabel')}
              </a>
              <Link
                className="inline-flex h-12 items-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent"
                href="/scan"
              >
                {t('scanLabel')}
              </Link>
            </div>
          </section>
        )}

        {open && sample.status === 'active' && canRecord && (
          <section aria-labelledby="observe" className="flex flex-col gap-3">
            <h2 id="observe" className="text-title font-semibold">
              {t('observationTitle', { day: open.day_offset ?? 0 })}
            </h2>
            {scanMethod ? (
              <ObservationForm
                userId={user.id}
                observationId={open.id}
                runId={sample.run_id}
                sampleId={sample.id}
                scanMethod={scanMethod}
                variables={formVars}
                photoRequired={open.observation_templates?.photo_required ?? false}
                photoProtocol={sample.runs?.protocol_versions?.photo_protocol ?? ''}
              />
            ) : (
              <>
                <p className="text-body text-ink-muted">{t('scanToStart')}</p>
                <Link
                  className="inline-flex h-12 items-center justify-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent"
                  href="/scan"
                >
                  {t('scanLabel')}
                </Link>
              </>
            )}
          </section>
        )}

        <section aria-labelledby="schedule" className="flex flex-col gap-3">
          <h2 id="schedule" className="text-title font-semibold">
            {t('schedule')}
          </h2>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(observations ?? []).map((o) => {
              const st = observationDisplayStatus(
                {
                  status: o.status,
                  windowStart: o.window_start,
                  windowEnd: o.window_end,
                  lateUntil: o.late_until,
                },
                now,
              );
              return (
                <li
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <span className="text-body">
                    {o.kind === 'scheduled'
                      ? t('day', { day: o.day_offset ?? 0 })
                      : t('unscheduled')}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-dense text-ink-muted">
                    {o.received_at
                      ? s('submission.received', {
                          time: format.dateTime(new Date(o.received_at), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }),
                        })
                      : o.window_start && o.window_end
                        ? t('window', {
                            from: format.dateTime(new Date(o.window_start), {
                              dateStyle: 'medium',
                            }),
                            to: format.dateTime(new Date(new Date(o.window_end).getTime() - 1), {
                              dateStyle: 'medium',
                            }),
                          })
                        : ''}
                    {o.late && <Badge tone="warn">{t('late')}</Badge>}
                    <Badge tone={STATUS_TONE[st] ?? 'neutral'}>{t(`obs.${st}`)}</Badge>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
