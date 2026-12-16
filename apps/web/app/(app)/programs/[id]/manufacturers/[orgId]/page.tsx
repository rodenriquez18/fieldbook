import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import {
  addConditionalItem,
  allocateRun,
  decideEscalation,
  decideItem,
  expertApproveEscalation,
  generateAgreement,
  requestEscalation,
  setProgramManager,
  closeAssignmentEarly,
  withdrawAgreement,
} from '@/lib/manufacturers/actions';
import { addChecklistItem } from '@/lib/checklist/actions';
import {
  AUTO_ITEMS,
  calibrationState,
  ITEM_TONE,
  QUAL_TONE,
  USES,
} from '@/lib/manufacturers/labels';
import { createClient } from '@/lib/supabase/server';
import { canDesign, canVerifyAsExpert, datafieldRoles } from '@/lib/work/staff';

/**
 * One manufacturer's qualification for one program (spec: Manufacturer qualification;
 * Agreements and contracts): the eligibility checklist, escalations, records, runs and
 * agreement versions. The database enforces every rule; this page only offers the actions.
 */
export default async function QualificationPage({
  params,
}: {
  params: Promise<{ id: string; orgId: string }>;
}) {
  const { id, orgId } = await params;
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  const designer = canDesign(roles);
  const expert = canVerifyAsExpert(roles);
  const admin = isDatafieldAdmin(user);
  const t = await getTranslations('Manufacturers');
  const comp = await getTranslations('Compliance');
  const c = await getTranslations('Checklist');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const [{ data: program }, { data: org }, { data: q }] = await Promise.all([
    supabase.from('programs').select('id, code, program_type').eq('id', id).maybeSingle(),
    supabase.from('organizations').select('id, code, name').eq('id', orgId).maybeSingle(),
    supabase
      .from('program_qualifications')
      .select(
        'id, status, qualification_items ( id, label, kind, status, requirement, note, escalations ( id, status, reason, requested_by, expert_id, expert_note, expert_approved_at, decision_note ) )',
      )
      .eq('program_id', id)
      .eq('organization_id', orgId)
      .maybeSingle(),
  ]);
  if (!program || !org || !q) notFound();

  const [
    { data: caps },
    { data: equipment },
    { data: checks },
    { data: assignment },
    { data: agreements },
    { data: templates },
    { data: planned },
  ] = await Promise.all([
    supabase
      .from('manufacturer_capabilities')
      .select('*')
      .eq('organization_id', orgId)
      .maybeSingle(),
    supabase
      .from('equipment')
      .select('id, name, model, precision, calibration_certificate, calibration_valid_until')
      .eq('organization_id', orgId)
      .is('retired_at', null)
      .order('name'),
    supabase
      .from('device_checks')
      .select('*')
      .eq('organization_id', orgId)
      .order('checked_at', { ascending: false })
      .limit(1),
    supabase
      .from('assignments')
      .select(
        'id, program_manager_id, closed_early_on, closed_early_reason, runs ( id, code, stage, currency, terms_version, closed_early_at )',
      )
      .eq('program_id', id)
      .eq('organization_id', orgId)
      .maybeSingle(),
    supabase
      .from('agreements')
      .select(
        'id, version, withdrawn_at, rate_per_run_minor, currency, agreement_acceptances ( accepted_at ), agreement_declines ( reason )',
      )
      .eq('program_id', id)
      .eq('organization_id', orgId)
      .order('version'),
    supabase
      .from('agreement_templates')
      .select('id, name, version')
      .order('name')
      .order('version', { ascending: false }),
    supabase
      .from('runs')
      .select('id, code')
      .eq('program_id', id)
      .is('assignment_id', null)
      .eq('stage', 'planned')
      .order('run_number'),
  ]);
  const items = [...q.qualification_items].sort((a, b) =>
    a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === 'hard_blocker' ? -1 : 1,
  );
  const escalations = items.flatMap((i) => i.escalations.map((e) => ({ ...e, item: i })));
  const check = checks?.[0];
  // Tenkara staff who can be a manufacturer's program manager (decision 0006).
  const { data: staff } = await supabase
    .from('memberships')
    .select('user_id, profiles ( full_name, email ), organizations!inner ( kind )')
    .eq('organizations.kind', 'datafield')
    .eq('status', 'active');
  const staffOptions = [
    ...new Map(
      (staff ?? []).map((m) => [
        m.user_id,
        { value: m.user_id, label: m.profiles?.full_name || m.profiles?.email || m.user_id },
      ]),
    ).values(),
  ];
  const waiting = (agreements ?? []).find((a) => !a.agreement_acceptances && !a.withdrawn_at);
  // Rates come through a function that applies earnings visibility (QA-030).
  const { data: moneyRows } = assignment
    ? await supabase.rpc('assignment_money', { p_assignment: assignment.id })
    : { data: [] };
  // Performance history across the manufacturer's real programs (Datafield only).
  const { data: perfRaw } = await supabase.rpc('manufacturer_performance', { p_org: orgId });
  const perf = (perfRaw ?? null) as
    | null
    | (Record<string, number> & {
        recent_audits: {
          kind: string;
          status: string;
          reason: string;
          result: string;
          run: string;
          program: string;
        }[];
      });
  const pct = (n: number, d: number) => (d === 0 ? '—' : `${Math.round((n / d) * 100)}%`);
  const { data: checklist } = assignment
    ? await supabase
        .from('checklist_items')
        .select('id, title, status, runs ( code )')
        .eq('assignment_id', assignment.id)
        .order('created_at')
    : { data: [] };
  const rates = new Map(
    (moneyRows ?? []).flatMap((m) =>
      m.run_id && m.rate_minor !== null ? [[m.run_id, m.rate_minor]] : [],
    ),
  );
  const money = (m: number, c: string) =>
    format.number(m / (['JPY', 'KRW', 'VND', 'CLP', 'ISK'].includes(c) ? 1 : 100), {
      style: 'currency',
      currency: c,
    });

  return (
    <>
      <PageHeader
        title={`${org.code} · ${org.name}`}
        actions={
          program.program_type !== 'real' ? <SyntheticMarker label={s('synthetic')} /> : undefined
        }
      />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            prefetch={false}
            href={`/programs/${id}/manufacturers`}
            className="text-dense text-accent underline"
          >
            {t('title', { program: program.code })}
          </Link>
          <Badge tone={QUAL_TONE[q.status] ?? 'neutral'}>
            {t('qualification')}: {t(`qstatus.${q.status}`)}
          </Badge>
        </div>

        {/* Eligibility checklist */}
        <section aria-labelledby="checklist" className="flex flex-col gap-3">
          <h2 id="checklist" className="text-title font-semibold">
            {t('checklist')}
          </h2>
          <p className="text-dense text-ink-muted">{t('checklistHelp')}</p>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {items.map((i) => {
              const auto = i.requirement !== null && AUTO_ITEMS.includes(i.requirement);
              const pending = i.escalations.some((e) => e.status === 'pending');
              return (
                <li
                  key={i.id}
                  className="flex flex-col gap-2 px-4 py-3"
                  data-requirement={i.requirement ?? ''}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="text-body">{i.label}</span>
                    <span className="flex flex-wrap gap-2">
                      <Badge tone={i.kind === 'hard_blocker' ? 'bad' : 'neutral'}>
                        {t(`kind.${i.kind}`)}
                      </Badge>
                      <Badge tone={ITEM_TONE[i.status] ?? 'neutral'}>
                        {t(`istatus.${i.status}`)}
                      </Badge>
                    </span>
                  </div>
                  {i.note && <p className="text-dense text-ink-muted">{i.note}</p>}
                  {auto && i.status !== 'escalated' ? (
                    <p className="text-dense text-ink-muted">{t('auto')}</p>
                  ) : i.requirement === 'safety' && i.status !== 'passed' ? (
                    <p className="text-dense text-ink-muted">{t('safetyByManufacturer')}</p>
                  ) : null}
                  {designer && !auto && i.requirement !== 'safety' && i.status !== 'escalated' && (
                    <div className="flex flex-wrap gap-2">
                      {i.status !== 'passed' && (
                        <ActionForm action={decideItem} submitLabel={t('pass')}>
                          <Hidden
                            values={{ programId: id, itemId: i.id, status: 'passed', note: '' }}
                          />
                        </ActionForm>
                      )}
                      {i.status !== 'failed' && (
                        <ActionForm action={decideItem} submitLabel={t('fail')} variant="tertiary">
                          <Hidden
                            values={{ programId: id, itemId: i.id, status: 'failed', note: '' }}
                          />
                        </ActionForm>
                      )}
                    </div>
                  )}
                  {i.kind === 'hard_blocker' && i.status !== 'passed' && (
                    <p className="text-dense text-bad">{t('hardNoOverride')}</p>
                  )}
                  {(designer || admin) &&
                    i.kind === 'conditional' &&
                    (i.status === 'open' || i.status === 'failed') &&
                    !pending && (
                      <ActionForm action={requestEscalation} submitLabel={t('escalate')} reset>
                        <Hidden values={{ programId: id, itemId: i.id }} />
                        <TextInput label={t('reason')} name="reason" required />
                      </ActionForm>
                    )}
                </li>
              );
            })}
          </ul>
          {designer && (
            <ActionForm action={addConditionalItem} submitLabel={t('add')} reset>
              <Hidden values={{ programId: id, qualificationId: q.id }} />
              <h3 className="text-body font-medium">{t('addItem')}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <Select
                  label={t('requirement')}
                  name="requirement"
                  options={[
                    { value: 'optional_certification', label: t('req.optional_certification') },
                    { value: 'alt_measurement', label: t('req.alt_measurement') },
                  ]}
                />
                <TextInput label={t('description')} name="label" required />
              </div>
            </ActionForm>
          )}
        </section>

        {/* Escalations (QA-032, QA-052) */}
        <section aria-labelledby="escalations" className="flex flex-col gap-3">
          <h2 id="escalations" className="text-title font-semibold">
            {t('escalations')}
          </h2>
          {escalations.length === 0 ? (
            <p className="text-body text-ink-muted">{t('noEscalations')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {escalations.map((e) => (
                <li key={e.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="text-body">{e.item.label}</span>
                    <Badge
                      tone={
                        e.status === 'approved'
                          ? 'info'
                          : e.status === 'rejected'
                            ? 'neutral'
                            : 'warn'
                      }
                    >
                      {t(`esc.${e.status}`)}
                    </Badge>
                  </div>
                  <p className="text-dense">{e.reason}</p>
                  {e.expert_approved_at && (
                    <p className="text-dense text-ink-muted">
                      {t('expertApproved', { note: e.expert_note ?? '' })}
                    </p>
                  )}
                  {e.decision_note && (
                    <p className="text-dense text-ink-muted">{e.decision_note}</p>
                  )}
                  {e.status === 'pending' && e.requested_by === user.id && (
                    <p className="text-dense text-ink-muted">{t('yours')}</p>
                  )}
                  {e.status === 'pending' &&
                    e.item.requirement === 'alt_measurement' &&
                    !e.expert_approved_at && (
                      <>
                        <p className="text-dense text-ink-muted">{t('needsExpert')}</p>
                        {expert && e.requested_by !== user.id && (
                          <ActionForm
                            action={expertApproveEscalation}
                            submitLabel={t('expertApprove')}
                          >
                            <Hidden values={{ programId: id, escalationId: e.id }} />
                            <TextArea label={t('expertNote')} name="note" required />
                          </ActionForm>
                        )}
                      </>
                    )}
                  {e.status === 'pending' && (designer || admin) && e.requested_by !== user.id && (
                    <div className="flex flex-wrap items-end gap-3">
                      <ActionForm
                        action={decideEscalation}
                        submitLabel={t('approve')}
                        variant="primary"
                      >
                        <Hidden values={{ programId: id, escalationId: e.id, approve: 'true' }} />
                        <TextInput label={t('decisionNote')} name="note" />
                      </ActionForm>
                      <ActionForm
                        action={decideEscalation}
                        submitLabel={t('reject')}
                        variant="tertiary"
                      >
                        <Hidden
                          values={{ programId: id, escalationId: e.id, approve: 'false', note: '' }}
                        />
                      </ActionForm>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Records the manufacturer keeps */}
        <section aria-labelledby="records" className="flex flex-col gap-3">
          <h2 id="records" className="text-title font-semibold">
            {t('records')}
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-4">
              <h3 className="text-dense font-medium">{t('capabilities')}</h3>
              {caps ? (
                <ul className="text-dense text-ink-muted">
                  {[
                    caps.categories.join(', '),
                    caps.sites.join(', '),
                    caps.batch_min || caps.batch_max
                      ? `${caps.batch_min ?? '?'}–${caps.batch_max ?? '?'} ${caps.batch_unit}`
                      : '',
                    caps.storage_conditions.join(', '),
                    caps.certifications.join(', '),
                    caps.safety_contact,
                  ]
                    .filter(Boolean)
                    .map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                </ul>
              ) : (
                <p className="text-dense text-ink-muted">{t('noCapabilities')}</p>
              )}
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-4">
              <h3 className="text-dense font-medium">{t('equipment')}</h3>
              {(equipment ?? []).length === 0 ? (
                <p className="text-dense text-ink-muted">{t('noEquipment')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-dense">
                  {(equipment ?? []).map((e) => {
                    const state = calibrationState(
                      e.calibration_valid_until,
                      e.calibration_certificate,
                      today,
                    );
                    return (
                      <li key={e.id}>
                        {e.name} {e.model && `(${e.model})`}{' '}
                        <span className={state === 'valid' ? 'text-ink-muted' : 'text-bad'}>
                          {state === 'valid'
                            ? t('calibratedUntil', { date: e.calibration_valid_until ?? '' })
                            : state === 'expired'
                              ? t('expired')
                              : t('notCalibrated')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-4">
              <h3 className="text-dense font-medium">{t('deviceCheck')}</h3>
              {check ? (
                <p className="text-dense text-ink-muted">
                  {format.dateTime(new Date(check.checked_at), { dateStyle: 'medium' })} ·{' '}
                  {check.devices}
                  {check.photography_allowed ? '' : ` · ${check.photo_alternative}`}
                </p>
              ) : (
                <p className="text-dense text-ink-muted">{t('noDeviceCheck')}</p>
              )}
            </div>
          </div>
        </section>

        {assignment && (
          <section aria-labelledby="program-manager" className="flex flex-col gap-3">
            <h2 id="program-manager" className="text-title font-semibold">
              {t('pm.title')}
            </h2>
            <p className="text-dense text-ink-muted">{t('pm.help')}</p>
            <ActionForm action={setProgramManager} submitLabel={t('pm.save')}>
              <Hidden
                values={{ programId: id, organizationId: orgId, assignmentId: assignment.id }}
              />
              <Select
                label={t('pm.label')}
                name="userId"
                defaultValue={assignment.program_manager_id ?? ''}
                options={[{ value: '', label: t('pm.none') }, ...staffOptions]}
              />
            </ActionForm>
          </section>
        )}

        {assignment?.closed_early_on && (
          <p role="status" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
            {t('closeEarly.closed', {
              date: format.dateTime(new Date(`${assignment.closed_early_on}T12:00:00`), {
                dateStyle: 'medium',
              }),
              reason: assignment.closed_early_reason ?? '',
            })}
          </p>
        )}
        {assignment && admin && !assignment.closed_early_on && (
          <section aria-labelledby="early-close" className="flex flex-col gap-3">
            <h2 id="early-close" className="text-title font-semibold">
              {t('closeEarly.title')}
            </h2>
            <p className="text-dense text-ink-muted">{t('closeEarly.help')}</p>
            <ActionForm
              action={closeAssignmentEarly}
              submitLabel={t('closeEarly.submit')}
              variant="destructive"
            >
              <Hidden
                values={{ programId: id, organizationId: orgId, assignmentId: assignment.id }}
              />
              <div className="grid gap-3 md:grid-cols-2">
                <TextInput
                  label={t('closeEarly.date')}
                  name="closeOn"
                  type="date"
                  defaultValue={today}
                  max={today}
                  required
                />
                <TextInput label={t('closeEarly.reason')} name="reason" required />
              </div>
              <Check name="confirm" value="yes" label={t('closeEarly.confirm')} />
            </ActionForm>
          </section>
        )}

        <Link
          prefetch={false}
          href={`/compliance?org=${orgId}`}
          className="self-start text-body text-accent underline"
        >
          {comp('link')}
        </Link>
        <Link
          prefetch={false}
          href={`/materials?org=${orgId}`}
          className="self-start text-body text-accent underline"
        >
          {t('materialsLink')}
        </Link>

        {/* Runs */}
        {assignment && (
          <section aria-labelledby="runs" className="flex flex-col gap-3">
            <h2 id="runs" className="text-title font-semibold">
              {t('runs')}
            </h2>
            <ul className="flex flex-wrap gap-2 text-dense">
              {assignment.runs.map((r) => (
                <li key={r.id}>
                  <Link prefetch={false} href={`/runs/${r.id}`} className="text-accent underline">
                    {r.code}
                  </Link>
                  {rates.get(r.id) !== undefined && r.currency && (
                    <span className="text-ink-muted">
                      {' '}
                      · {money(rates.get(r.id) ?? 0, r.currency)} (v{r.terms_version})
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {designer &&
              ((planned ?? []).length === 0 ? (
                <p className="text-dense text-ink-muted">{t('noPlanned')}</p>
              ) : (
                <ActionForm action={allocateRun} submitLabel={t('allocateButton')}>
                  <Hidden values={{ programId: id, assignmentId: assignment.id }} />
                  <Select
                    label={t('allocate')}
                    name="runId"
                    options={(planned ?? []).map((r) => ({ value: r.id, label: r.code ?? '' }))}
                  />
                </ActionForm>
              ))}
          </section>
        )}

        {/* Checklist tasks (spec: Instructions and checklist: manual tasks with proof upload) */}
        {assignment && (
          <section aria-labelledby="checklist-tasks" className="flex flex-col gap-3">
            <h2 id="checklist-tasks" className="text-title font-semibold">
              {c('title')}
            </h2>
            {(checklist ?? []).length === 0 ? (
              <p className="text-body text-ink-muted">{c('none')}</p>
            ) : (
              <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
                {(checklist ?? []).map((item) => (
                  <li key={item.id}>
                    <Link
                      prefetch={false}
                      href={`/checklist/${item.id}`}
                      className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2 hover:bg-surface-sunken"
                    >
                      <span className="text-body">
                        {item.title}
                        {item.runs ? ` · ${item.runs.code}` : ''}
                      </span>
                      <Badge
                        tone={
                          item.status === 'open'
                            ? 'info'
                            : item.status === 'done'
                              ? 'ok'
                              : 'neutral'
                        }
                      >
                        {c(`statuses.${item.status}`)}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {designer && (
              <ActionForm action={addChecklistItem} submitLabel={c('add')} reset>
                <Hidden values={{ programId: id, orgId, assignmentId: assignment.id }} />
                <div className="grid gap-3 md:grid-cols-2">
                  <TextInput label={c('taskTitle')} name="title" required maxLength={200} />
                  <Select
                    label={c('run')}
                    name="runId"
                    options={[
                      { value: '', label: c('wholeAssignment') },
                      ...assignment.runs.map((r) => ({ value: r.id, label: r.code ?? '' })),
                    ]}
                  />
                  <TextInput label={c('dueDate')} name="dueDate" type="date" />
                </div>
                <TextArea label={c('instructions')} name="instructions" maxLength={4000} />
                <Check label={c('requiresProof')} name="requiresProof" />
              </ActionForm>
            )}
          </section>
        )}

        {/* Performance history (spec: visible to Datafield only) */}
        {perf && (
          <section aria-labelledby="performance" className="flex flex-col gap-3">
            <h2 id="performance" className="text-title font-semibold">
              {c('perfTitle')}
            </h2>
            <p className="text-dense text-ink-muted">{c('perfHelp')}</p>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="performance">
              {(
                [
                  [
                    'perfVerified',
                    pct(perf.runs_verified ?? 0, perf.runs_produced ?? 0),
                    `${perf.runs_verified ?? 0} / ${perf.runs_produced ?? 0}`,
                  ],
                  [
                    'perfCorrected',
                    pct(perf.runs_corrected ?? 0, perf.runs_reviewed ?? 0),
                    `${perf.runs_corrected ?? 0} / ${perf.runs_reviewed ?? 0}`,
                  ],
                  [
                    'perfLateMissed',
                    `${perf.observations_late ?? 0} · ${perf.observations_missed ?? 0}`,
                    c('perfOf', { n: perf.observations_due ?? 0 }),
                  ],
                  [
                    'perfAudits',
                    `${perf.audits_open ?? 0} · ${perf.audits_closed ?? 0}`,
                    c('perfOpenClosed'),
                  ],
                ] as const
              ).map(([k, v, sub]) => (
                <div key={k} className="rounded-md border border-rule bg-surface p-3">
                  <dt className="text-dense text-ink-muted">{c(k)}</dt>
                  <dd className="text-title font-semibold tabular-nums">{v}</dd>
                  <dd className="text-caption text-ink-muted">{sub}</dd>
                </div>
              ))}
            </dl>
            {perf.recent_audits.length > 0 && (
              <ul className="flex flex-col gap-1 text-dense" aria-label={c('perfRecent')}>
                {perf.recent_audits.map((a, i) => (
                  <li key={i}>
                    {a.program} · {a.run} · {a.kind.replaceAll('_', ' ')} · {a.status}
                    {a.result ? ` · ${a.result}` : ` · ${a.reason}`}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Agreements */}
        <section aria-labelledby="agreements" className="flex flex-col gap-3">
          <h2 id="agreements" className="text-title font-semibold">
            {t('agreements')}
          </h2>
          {(agreements ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noAgreements')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(agreements ?? []).map((a) => {
                const state = a.agreement_acceptances
                  ? 'accepted'
                  : a.withdrawn_at
                    ? 'withdrawn'
                    : a.agreement_declines
                      ? 'declined'
                      : 'waiting';
                return (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <span className="flex flex-col">
                      <Link
                        prefetch={false}
                        href={`/agreements/${a.id}`}
                        className="text-body text-accent underline"
                      >
                        v{a.version} · {money(a.rate_per_run_minor, a.currency)}
                      </Link>
                      {a.agreement_declines && (
                        <span className="text-dense text-ink-muted">
                          {t('declinedReason', { reason: a.agreement_declines.reason })}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge
                        tone={
                          state === 'accepted' ? 'ok' : state === 'waiting' ? 'warn' : 'neutral'
                        }
                      >
                        {t(`astatus.${state}`)}
                      </Badge>
                      {admin && (state === 'waiting' || state === 'declined') && (
                        <ActionForm
                          action={withdrawAgreement}
                          submitLabel={t('withdraw')}
                          variant="tertiary"
                        >
                          <Hidden values={{ programId: id, agreementId: a.id }} />
                        </ActionForm>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {!admin ? (
            <p className="text-dense text-ink-muted">{t('adminOnly')}</p>
          ) : (
            !waiting && (
              <ActionForm
                action={generateAgreement}
                submitLabel={t('generateButton')}
                variant="primary"
              >
                <Hidden values={{ programId: id, organizationId: orgId }} />
                <h3 className="text-body font-medium">{t('generate')}</h3>
                <p className="text-dense text-ink-muted">{t('generateHelp')}</p>
                <div className="grid gap-3 md:grid-cols-3">
                  <Select
                    label={t('template')}
                    name="templateId"
                    options={(templates ?? []).map((tp) => ({
                      value: tp.id,
                      label: `${tp.name} v${tp.version}`,
                    }))}
                  />
                  <TextInput
                    label={t('currency')}
                    name="currency"
                    defaultValue="USD"
                    maxLength={3}
                    required
                  />
                  <TextInput label={t('rate')} name="rate" inputMode="decimal" required />
                  <Select
                    label={t('paymentTerms')}
                    name="payment_terms"
                    options={[
                      { value: 'at_completion', label: t('terms.at_completion') },
                      { value: 'per_verified_run', label: t('terms.per_verified_run') },
                      { value: 'milestones', label: t('terms.milestones') },
                    ]}
                  />
                  <TextInput
                    label={t('milestonePct')}
                    name="production_milestone_pct"
                    inputMode="decimal"
                    help={t('milestonePctHelp')}
                  />
                  <TextInput label={t('runsAssigned')} name="runs_assigned" inputMode="numeric" />
                  <TextInput label={t('deposit')} name="deposit" inputMode="decimal" />
                  <TextInput label={t('startDate')} name="start_date" type="date" />
                  <TextInput label={t('endDate')} name="end_date" type="date" />
                  <TextInput label={t('dueDays')} name="payment_due_days" inputMode="numeric" />
                  <TextInput label={t('schedule')} name="payment_schedule" />
                  <TextInput label={t('partial')} name="partial_data_terms" />
                  <TextInput label={t('earlyClose')} name="early_close_terms" />
                </div>
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-dense font-medium">{t('sla.title')}</legend>
                  <div className="grid gap-3 md:grid-cols-3">
                    <TextInput
                      label={t('sla.productionDays')}
                      name="sla_production_days"
                      inputMode="numeric"
                    />
                    <TextInput
                      label={t('sla.lateProduction')}
                      name="sla_late_production_pct"
                      inputMode="decimal"
                    />
                    <TextInput
                      label={t('sla.lateObservation')}
                      name="sla_late_observation_pct"
                      inputMode="decimal"
                    />
                    <TextInput
                      label={t('sla.missedObservation')}
                      name="sla_missed_observation_pct"
                      inputMode="decimal"
                    />
                    <TextInput
                      label={t('sla.correction')}
                      name="sla_correction_pct"
                      inputMode="decimal"
                    />
                    <TextInput
                      label={t('sla.invalid')}
                      name="sla_invalid_pct"
                      inputMode="decimal"
                    />
                    <TextInput label={t('sla.cap')} name="sla_cap_pct" inputMode="decimal" />
                  </div>
                </fieldset>
                <fieldset className="flex flex-col gap-1">
                  <legend className="text-dense font-medium">{t('uses')}</legend>
                  <div className="flex flex-wrap gap-x-6">
                    {USES.map((u) => (
                      <Check key={u} name="uses" value={u} label={t(`use.${u}`)} />
                    ))}
                  </div>
                </fieldset>
                <Check name="invoice_required" value="true" label={t('invoiceRequired')} />
              </ActionForm>
            )
          )}
        </section>
      </div>
    </>
  );
}
