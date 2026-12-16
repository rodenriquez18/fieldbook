import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { observationDisplayStatus } from '@fieldbook/domain';
import { PageHeader } from '@/components/shell/page-header';
import { GuidelinesGate } from '@/components/work/guidelines-gate';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ObservationForm, type ObservationVariable } from './observation-form';
import { SampleActions } from './sample-actions';
import { UnscheduledCheck } from './unscheduled-check';
import { LivePhotoRequest } from './live-photo-request';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextInput } from '@/components/design/inputs';
import { requireActiveUser } from '@/lib/auth/session';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { extendObservation } from '@/lib/work/review-actions';
import type { Tone } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';
import { FORM_VARIABLE_COLUMNS, toFormVariable } from '@/lib/work/form-variables';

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
      'id, code, status, status_reason, storage_condition, storage_location, parent_sample_id, run_id, runs ( id, code, protocol_version_id, programs ( code, program_type ), protocol_versions ( photo_protocol ) )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!sample) notFound();
  // Photo location only where the program requires it and the company consented (spec: Evidence
  // capture); the database answers false to anyone who doesn't record on this run.
  const { data: withLocationData } = await supabase.rpc('run_location_wanted', {
    p_run: sample.run_id,
  });
  const withLocation = withLocationData === true;
  // EC-19: who may extend an observation (the database checks the company too).
  const canExtend =
    isDatafieldAdmin(user) ||
    user.memberships.some(
      (m) =>
        m.organizationKind === 'manufacturer' &&
        (m.roles.includes('supervisor') || m.roles.includes('company_owner')),
    );
  const synthetic = sample.runs?.programs?.program_type !== 'real';
  const [
    { data: observations },
    { data: variables },
    { data: family },
    { data: history },
    { data: liveRequests },
  ] = await Promise.all([
    supabase
      .from('observations')
      .select(
        'id, kind, day_offset, status, status_reason, window_start, window_end, late_until, submitted_at, received_at, late, extension_note, extended_at, observation_templates ( variable_keys, photo_required, video_required, label_in_photo )',
      )
      .eq('sample_id', id)
      .order('day_offset', { nullsFirst: false })
      .order('submitted_at'),
    supabase
      .from('variables')
      .select(FORM_VARIABLE_COLUMNS)
      .eq('protocol_version_id', sample.runs?.protocol_version_id ?? '')
      .eq('stage', 'observation')
      .order('sort_order'),
    // Parent and children (QA-009).
    supabase
      .from('samples')
      .select('id, code, status, parent_sample_id')
      .or(
        `parent_sample_id.eq.${id}${sample.parent_sample_id ? `,id.eq.${sample.parent_sample_id}` : ''}`,
      )
      .order('sample_number'),
    supabase
      .from('custody_events')
      .select('id, kind, at, note, scan_method')
      .eq('sample_id', id)
      .order('at', { ascending: false }),
    // Live-photo requests from Datafield that are still open (spec: random evidence requests).
    supabase
      .from('evidence_requests')
      .select('id, code, due_at, status, answered_at')
      .eq('sample_id', id)
      .or(
        `and(status.eq.requested,due_at.gt.${new Date().toISOString()}),and(status.eq.answered,answered_at.gt.${new Date(Date.now() - 86_400_000).toISOString()})`,
      )
      .order('due_at'),
  ]);
  const parent = (family ?? []).find((f) => f.id === sample.parent_sample_id);
  const children = (family ?? []).filter((f) => f.parent_sample_id === id);
  const ended = ['consumed', 'destroyed', 'lost', 'transferred'].includes(sample.status);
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
    .filter((v) => (open?.observation_templates?.variable_keys ?? []).includes(v.key))
    .map((v) => toFormVariable(v));
  // An unscheduled check offers every observation variable; values are optional except one.
  const unscheduledVars: ObservationVariable[] = (variables ?? []).map((v) => {
    const f = toFormVariable(v);
    return { ...f, config: { ...f.config, required: false } };
  });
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
              <Link
                prefetch={false}
                className="text-accent underline"
                href={`/runs/${sample.run_id}`}
              >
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
          {sample.storage_location && (
            <div>
              <dt className="text-dense text-ink-muted">{t('location')}</dt>
              <dd className="text-body">{sample.storage_location}</dd>
            </div>
          )}
          {parent && (
            <div>
              <dt className="text-dense text-ink-muted">{t('splitFrom')}</dt>
              <dd className="text-body">
                <Link
                  prefetch={false}
                  className="font-mono text-accent underline"
                  href={`/samples/${parent.id}`}
                >
                  {parent.code}
                </Link>
              </dd>
            </div>
          )}
        </dl>

        {ended && (
          <p role="status" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
            {t('endedNote', {
              status: t(`statuses.${sample.status}`),
              reason: sample.status_reason,
            })}
          </p>
        )}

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
                prefetch={false}
                className="inline-flex h-12 items-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent"
                href={`/scan?expect=${sample.id}`}
              >
                {t('scanLabel')}
              </Link>
            </div>
          </section>
        )}

        {canRecord &&
          sample.status === 'active' &&
          (liveRequests ?? []).map((q) => (
            <section
              key={q.id}
              aria-labelledby={`live-${q.id}`}
              className="flex flex-col gap-3 rounded-md border border-info bg-surface p-4"
            >
              <h2 id={`live-${q.id}`} className="text-title font-semibold">
                {t('livePhoto.title')}
              </h2>
              {/* Answered in the last day: the confirmation stays after the page refreshes. */}
              {q.status === 'answered' ? (
                <p role="status" className="text-body text-ok">
                  {t('livePhoto.sent')}
                </p>
              ) : (
                <LivePhotoRequest
                  request={{ id: q.id, code: q.code }}
                  runId={sample.run_id}
                  sampleId={sample.id}
                  photoProtocol={sample.runs?.protocol_versions?.photo_protocol ?? ''}
                  withLocation={withLocation}
                  due={format.dateTime(new Date(q.due_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                />
              )}
            </section>
          ))}

        {open && sample.status === 'active' && canRecord && (
          <section aria-labelledby="observe" className="flex flex-col gap-3">
            <h2 id="observe" className="text-title font-semibold">
              {t('observationTitle', { day: open.day_offset ?? 0 })}
            </h2>
            {scanMethod ? (
              <GuidelinesGate versionId={sample.runs?.protocol_version_id ?? ''} userId={user.id}>
                <ObservationForm
                  userId={user.id}
                  observationId={open.id}
                  runId={sample.run_id}
                  sampleId={sample.id}
                  scanMethod={scanMethod}
                  variables={formVars}
                  photoRequired={open.observation_templates?.photo_required ?? false}
                  videoRequired={open.observation_templates?.video_required ?? false}
                  sampleCode={sample.code}
                  labelRequired={open.observation_templates?.label_in_photo ?? false}
                  photoProtocol={sample.runs?.protocol_versions?.photo_protocol ?? ''}
                  withLocation={withLocation}
                />
              </GuidelinesGate>
            ) : (
              <>
                <p className="text-body text-ink-muted">{t('scanToStart')}</p>
                <Link
                  prefetch={false}
                  className="inline-flex h-12 items-center justify-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent"
                  href={`/scan?expect=${sample.id}`}
                >
                  {t('scanLabel')}
                </Link>
              </>
            )}
          </section>
        )}

        {sample.status === 'active' && canRecord && scanMethod && (
          <section aria-labelledby="unscheduled" className="flex flex-col gap-3">
            <h2 id="unscheduled" className="text-title font-semibold">
              {t('unscheduledTitle')}
            </h2>
            <p className="text-dense text-ink-muted">
              {open ? '' : `${t('nothingDue')} `}
              {t('unscheduledHelp')}
            </p>
            <UnscheduledCheck startOpen={!open}>
              <GuidelinesGate versionId={sample.runs?.protocol_version_id ?? ''} userId={user.id}>
                <ObservationForm
                  userId={user.id}
                  observationId={null}
                  runId={sample.run_id}
                  sampleId={sample.id}
                  scanMethod={scanMethod}
                  variables={unscheduledVars}
                  photoRequired={false}
                  photoProtocol={sample.runs?.protocol_versions?.photo_protocol ?? ''}
                  withLocation={withLocation}
                />
              </GuidelinesGate>
            </UnscheduledCheck>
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
                  {o.status === 'not_applicable' && o.status_reason && (
                    <p className="w-full text-dense text-ink-muted">{o.status_reason}</p>
                  )}
                  {o.extension_note && (
                    <p className="w-full text-dense text-ink-muted">
                      {t('extended', { note: o.extension_note })}
                    </p>
                  )}
                  {canExtend &&
                    o.kind === 'scheduled' &&
                    o.status === 'scheduled' &&
                    !o.extended_at && (
                      <details className="w-full">
                        <summary className="min-h-11 cursor-pointer py-2 text-dense font-medium text-accent">
                          {t('extendOpen', { day: o.day_offset ?? 0 })}
                        </summary>
                        <ActionForm action={extendObservation} submitLabel={t('extendSubmit')}>
                          <Hidden values={{ observationId: o.id, sampleId: sample.id }} />
                          <div className="grid gap-3 md:grid-cols-2">
                            <TextInput
                              label={t('extendDays', { day: o.day_offset ?? 0 })}
                              name="days"
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={7}
                              defaultValue="1"
                              required
                            />
                            <TextInput
                              label={t('extendNote', { day: o.day_offset ?? 0 })}
                              name="note"
                              required
                            />
                          </div>
                        </ActionForm>
                      </details>
                    )}
                </li>
              );
            })}
          </ul>
        </section>

        {children.length > 0 && (
          <section aria-labelledby="children" className="flex flex-col gap-3">
            <h2 id="children" className="text-title font-semibold">
              {t('children')}
            </h2>
            <ul className="flex flex-wrap gap-3">
              {children.map((c) => (
                <li key={c.id}>
                  <Link
                    prefetch={false}
                    className="font-mono text-body text-accent underline"
                    href={`/samples/${c.id}`}
                  >
                    {c.code}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {canRecord && !ended && sample.status !== 'awaiting_label' && (
          <SampleActions sampleId={sample.id} />
        )}

        <section aria-labelledby="history" className="flex flex-col gap-3">
          <h2 id="history" className="text-title font-semibold">
            {t('history')}
          </h2>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(history ?? []).map((h) => (
              <li key={h.id} className="flex flex-col gap-1 px-4 py-3">
                <span className="flex flex-wrap items-center justify-between gap-2 text-body">
                  <span>{t(`custody.${h.kind}`)}</span>
                  <span className="text-dense text-ink-muted">
                    {format.dateTime(new Date(h.at), { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </span>
                {h.note && <span className="text-dense text-ink-muted">{h.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
