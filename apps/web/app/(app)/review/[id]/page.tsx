import Link from 'next/link';
import { StepTimeline } from '@/components/work/step-timeline';
import { RunEquipment } from '@/components/work/run-equipment';
import { EquipmentCheck } from '@/components/work/equipment-check';
import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextInput } from '@/components/design/inputs';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Measure } from '@/components/ui/measure';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { AnnotationForm, DecisionForm } from './forms';
import {
  ReviewControls,
  RevisionHistory,
  type AuditRow,
  type DisputeRow,
  type RequestRow,
  type RevisionRow,
} from './controls';
import { requireActiveUser } from '@/lib/auth/session';
import { OUTCOME_TONE, QUALITY_TONE } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';
import { evidenceUrls } from '@/lib/work/evidence-urls';
import { ClockGap } from '@/components/work/clock-gap';
import { canDesign, canReview, canVerifyAsExpert, datafieldRoles } from '@/lib/work/staff';
import { markProtocolBreaking, reviewProduction } from '@/lib/work/review-actions';

type Value = {
  value_number: number | null;
  value_boolean: boolean | null;
  value_text: string | null;
};
const shown = (m: Value) =>
  m.value_number !== null
    ? String(m.value_number)
    : m.value_boolean !== null
      ? m.value_boolean
        ? 'yes'
        : 'no'
      : (m.value_text ?? '');

/** Data review and expert verification of one run (spec: Review stages 2 and 3). */
export default async function ReviewRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  const t = await getTranslations('Work.review');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'id, code, stage, revision, program_id, protocol_version_id, quality_status, expert_status, outcome, proposed_outcome, produced_at, production_device_offset_ms, payment_terms, production_verified_at, programs ( code, name, program_type ), design_conditions ( code, label ), assignments ( organization_id, organizations ( code ) )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run) notFound();
  const synthetic = run.programs?.program_type === 'synthetic';

  const [
    { data: measurements },
    { data: observations },
    { data: flags },
    { data: evidence },
    { data: reviews },
    { data: annotations },
    { data: revisions },
    { data: requests },
    { data: audits },
    { data: disputes },
    { data: samples },
    { data: deviations },
  ] = await Promise.all([
    supabase
      .from('measurements')
      .select(
        'id, observation_id, target_value, value_number, value_boolean, value_text, unit, note, outside_tolerance, out_of_expected_range, variables ( key, name )',
      )
      .eq('run_id', id)
      // Current values only; replaced ones stay in the revision history.
      .is('superseded_by', null),
    supabase
      .from('observations')
      .select(
        'id, kind, day_offset, status, submitted_at, late, scan_method, actual_day_offset, device_offset_ms, samples ( code )',
      )
      .eq('run_id', id)
      .not('submitted_at', 'is', null)
      .order('submitted_at'),
    supabase
      .from('flags')
      .select('id, kind, detail, risk_weight')
      .eq('run_id', id)
      .order('created_at'),
    supabase
      .from('evidence')
      .select(
        'id, kind, observation_id, storage_path, capture_method, quality_override_reason, sha256_verified_at, status, device_offset_ms, evidence_derivatives ( kind, storage_path ), ai_reviews ( status, result, detail, model, prompt_version )',
      )
      .eq('run_id', id)
      .eq('status', 'received'),
    supabase
      .from('reviews')
      .select('id, stage, decision, outcome, note, decided_at, revision')
      .eq('run_id', id)
      .order('decided_at'),
    supabase
      .from('expert_annotations')
      .select('id, level, statement, confidence, alternatives, limitations, evidence_ids')
      .eq('run_id', id)
      .order('created_at'),
    // M10: corrections, live-photo requests, audits and disputes.
    supabase
      .from('revisions')
      .select('id, old_value, new_value, reason, created_at, variables ( name )')
      .eq('run_id', id)
      .order('created_at'),
    supabase
      .from('evidence_requests')
      .select('id, code, status, requested_at, due_at, samples ( code )')
      .eq('run_id', id)
      .order('requested_at', { ascending: false }),
    supabase
      .from('audits')
      .select('id, kind, reason, status, opened_at, result_note')
      .eq('run_id', id)
      .order('opened_at', { ascending: false }),
    supabase
      .from('disputes')
      .select('id, reason, status, opened_at, decision_note')
      .eq('run_id', id)
      .order('opened_at', { ascending: false })
      .limit(1),
    supabase.from('samples').select('id, code, status').eq('run_id', id).order('sample_number'),
    supabase
      .from('deviations')
      .select(
        'id, target_value, actual_value, tolerance, note, protocol_breaking, protocol_breaking_reason, variables ( name, unit )',
      )
      .eq('run_id', id)
      .order('created_at'),
  ]);
  const openAudit = (audits ?? []).some((a) => a.status === 'open');
  const urls = await evidenceUrls(evidence ?? []);
  const production = (measurements ?? []).filter((m) => m.observation_id === null);
  // The supervisor step (Rod: option A): nothing is reviewed while the company is still checking it.
  const { count: withSupervisor } = await supabase
    .from('supervisor_holds')
    .select('id', { count: 'exact', head: true })
    .eq('run_id', run.id)
    .neq('status', 'released');
  const held = (withSupervisor ?? 0) > 0;
  const dataStage =
    !held && run.quality_status === 'pending_review' && run.expert_status !== 'pending';
  const expertStage = !held && run.expert_status === 'pending';
  // Current values a reviewer can attach a correction instruction to.
  const fieldChoices = (measurements ?? []).map((m) => {
    const o = (observations ?? []).find((x) => x.id === m.observation_id);
    const name = m.variables?.name ?? '';
    return {
      measurementId: m.id,
      label: o
        ? t('fieldAt', { field: name, sample: o.samples?.code ?? '', day: o.day_offset ?? 0 })
        : t('fieldProduction', { field: name }),
    };
  });
  const designer = canDesign(roles);
  const evidenceChoices = (evidence ?? []).map((e) => {
    const o = (observations ?? []).find((x) => x.id === e.observation_id);
    return { id: e.id, label: o ? t('photoOf', { day: o.day_offset ?? 0 }) : t('photo') };
  });

  return (
    <>
      <PageHeader
        title={t('runTitle', { program: run.programs?.code ?? '', run: run.code ?? '' })}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <dt className="text-dense text-ink-muted">{t('condition')}</dt>
            <dd className="text-body">
              {run.design_conditions?.code} · {run.design_conditions?.label}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('manufacturer')}</dt>
            <dd className="font-mono text-body">{run.assignments?.organizations?.code ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{s('qualityHeading')}</dt>
            <dd className="flex flex-wrap gap-1">
              <Badge tone={QUALITY_TONE[run.quality_status]}>
                {s(`quality.${run.quality_status}`)}
              </Badge>
              {run.expert_status !== 'not_required' && (
                <Badge tone={run.expert_status === 'verified' ? 'ok' : 'info'}>
                  {t(`expert.${run.expert_status}`)}
                </Badge>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{s('outcomeHeading')}</dt>
            <dd className="flex flex-wrap gap-1">
              {run.outcome ? (
                <Badge tone={OUTCOME_TONE[run.outcome]}>{s(`outcome.${run.outcome}`)}</Badge>
              ) : null}
              {run.proposed_outcome && !run.outcome && (
                <span className="text-dense text-ink-muted">
                  {t('proposed', { outcome: s(`outcome.${run.proposed_outcome}`) })}
                </span>
              )}
            </dd>
          </div>
        </dl>

        {held && (
          <p role="status" className="rounded-md border border-info bg-surface p-4 text-body">
            {t('withSupervisor', { count: withSupervisor ?? 0 })}
          </p>
        )}

        <StepTimeline runId={run.id} versionId={run.protocol_version_id} />
        <RunEquipment runId={run.id} canAttach={false} />
        <EquipmentCheck
          runId={run.id}
          programId={run.program_id}
          orgId={run.assignments?.organization_id ?? null}
          canRecord={false}
        />

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-title font-semibold">{t('production')}</h2>
            {run.production_verified_at && <Badge tone="ok">{t('productionVerified')}</Badge>}
            <ClockGap ms={run.production_device_offset_ms} />
            <Link
              prefetch={false}
              className="text-dense text-accent underline"
              href={`/runs/${run.id}/batch-sheet`}
            >
              {t('batchSheet')}
            </Link>
          </div>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {production.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span className="text-body">{m.variables?.name}</span>
                <span className="flex flex-wrap items-center gap-2 text-body">
                  {m.target_value !== null && (
                    <span className="text-ink-muted">
                      {t('target')} <Measure value={String(m.target_value)} unit={m.unit ?? ''} />
                    </span>
                  )}
                  <span>
                    {t('actual')} <Measure value={shown(m)} unit={m.unit ?? ''} />
                  </span>
                  {m.outside_tolerance && <Badge tone="warn">{t('deviation')}</Badge>}
                  {m.out_of_expected_range && <Badge tone="warn">{t('outOfRange')}</Badge>}
                </span>
                {m.note && <p className="w-full text-dense text-ink-muted">{m.note}</p>}
              </li>
            ))}
          </ul>
          {dataStage &&
            canReview(roles) &&
            run.payment_terms === 'milestones' &&
            run.stage === 'produced' &&
            !run.production_verified_at && (
              <ActionForm action={reviewProduction} submitLabel={t('verifyProduction')}>
                <Hidden values={{ runId: run.id, revision: String(run.revision) }} />
                <p className="text-dense text-ink-muted">{t('verifyProductionHelp')}</p>
                <TextInput label={t('productionNote')} name="note" />
              </ActionForm>
            )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t('observations')}</h2>
          {(observations ?? []).map((o) => (
            <article
              key={o.id}
              className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4"
            >
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-body font-medium">
                  {o.samples?.code} ·{' '}
                  {o.kind === 'scheduled'
                    ? t('day', { day: o.day_offset ?? 0 })
                    : t('unscheduled', { day: String(o.actual_day_offset ?? '') })}
                </h3>
                <span className="flex flex-wrap gap-1">
                  {o.late && <Badge tone="warn">{t('late')}</Badge>}
                  {o.scan_method === 'typed' && <Badge tone="warn">{t('typed')}</Badge>}
                  <ClockGap ms={o.device_offset_ms} />
                  <span className="text-dense text-ink-muted">
                    {format.dateTime(new Date(o.submitted_at ?? ''), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </span>
              </header>
              <ul className="grid gap-1 text-body sm:grid-cols-2">
                {(measurements ?? [])
                  .filter((m) => m.observation_id === o.id)
                  .map((m) => (
                    <li key={m.id}>
                      {m.variables?.name}: <Measure value={shown(m)} unit={m.unit ?? ''} />
                      {m.out_of_expected_range && (
                        <Badge tone="warn" className="ml-2">
                          {t('outOfRange')}
                        </Badge>
                      )}
                      {m.note && <span className="block text-dense text-ink-muted">{m.note}</span>}
                    </li>
                  ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                {(evidence ?? [])
                  .filter((e) => e.observation_id === o.id)
                  .map((e) => {
                    const u = urls.get(e.id);
                    if (u && e.kind === 'video')
                      return (
                        <div key={e.id} className="flex flex-col gap-1">
                          <video
                            src={u.full}
                            controls
                            playsInline
                            preload="metadata"
                            aria-label={t('videoOf', { day: o.day_offset ?? 0 })}
                            className="h-48 w-auto rounded-sm border border-rule bg-ink"
                          />
                          <span className="text-caption text-ink-muted">
                            {e.sha256_verified_at ? t('checksumVerified') : t('checksumPending')}
                          </span>
                        </div>
                      );
                    return u ? (
                      <a
                        key={e.id}
                        href={u.full}
                        target="_blank"
                        rel="noreferrer"
                        className="flex flex-col gap-1"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                        <img
                          src={u.thumb}
                          alt={t('photoOf', { day: o.day_offset ?? 0 })}
                          loading="lazy"
                          className="h-32 w-auto rounded-sm border border-rule object-cover"
                        />
                        <span className="text-caption text-ink-muted">
                          {e.sha256_verified_at ? t('checksumVerified') : t('checksumPending')}
                          {e.capture_method === 'file_picker' ? ` · ${t('picked')}` : ''}
                        </span>
                        <ClockGap ms={e.device_offset_ms} />
                        <AiNote review={e.ai_reviews?.[0] ?? null} />
                      </a>
                    ) : null;
                  })}
              </div>
            </article>
          ))}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">
            {t('flags', { count: (flags ?? []).length })}
          </h2>
          {(flags ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noFlags')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(flags ?? []).map((f) => (
                <li
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body"
                >
                  <span>
                    {t.has(`flag.${f.kind}`) ? t(`flag.${f.kind}`) : f.kind.replaceAll('_', ' ')}{' '}
                    {f.detail && <span className="text-dense text-ink-muted">· {f.detail}</span>}
                  </span>
                  <Badge tone="warn">{t('weight', { weight: f.risk_weight })}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        {(deviations ?? []).length > 0 && (
          <section aria-labelledby="deviations" className="flex flex-col gap-3">
            <h2 id="deviations" className="text-title font-semibold">
              {t('deviationsTitle')}
            </h2>
            <p className="text-dense text-ink-muted">{t('deviationsHelp')}</p>
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(deviations ?? []).map((d) => (
                <li key={d.id} className="flex flex-col gap-2 px-4 py-3 text-body">
                  <span className="flex flex-wrap items-center gap-2">
                    {t('deviationLine', {
                      name: d.variables?.name ?? '',
                      actual: String(d.actual_value),
                      target: String(d.target_value),
                      tolerance: String(d.tolerance),
                      unit: d.variables?.unit ?? '',
                    })}
                    {d.protocol_breaking && <Badge tone="bad">{t('protocolBreaking')}</Badge>}
                  </span>
                  <span className="text-dense text-ink-muted">{d.note}</span>
                  {d.protocol_breaking_reason && (
                    <span className="text-dense text-bad">{d.protocol_breaking_reason}</span>
                  )}
                  {designer && !d.protocol_breaking && (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2 text-dense font-medium text-accent">
                        {t('markBreakingOpen')}
                      </summary>
                      <p className="text-dense text-ink-muted">{t('markBreakingHelp')}</p>
                      <ActionForm
                        action={markProtocolBreaking}
                        submitLabel={t('markBreaking')}
                        variant="destructive"
                      >
                        <Hidden values={{ deviationId: d.id, runId: run.id }} />
                        <TextInput label={t('markBreakingReason')} name="reason" required />
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {(annotations ?? []).length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('annotations')}</h2>
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(annotations ?? []).map((a) => (
                <li key={a.id} className="flex flex-col gap-1 px-4 py-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t(`level.${a.level}`)}</Badge>
                    <span className="text-body">{a.statement}</span>
                  </span>
                  <span className="text-dense text-ink-muted">
                    {t('confidence', { level: t(`confidenceLevel.${a.confidence}`) })}
                    {a.evidence_ids.length > 0 &&
                      ` · ${t('linkedEvidence', { count: a.evidence_ids.length })}`}
                    {a.alternatives && ` · ${t('alternativesShown', { text: a.alternatives })}`}
                    {a.limitations && ` · ${t('limitationsShown', { text: a.limitations })}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(reviews ?? []).length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-title font-semibold">{t('history')}</h2>
            <ul className="flex flex-col gap-1 text-dense text-ink-muted">
              {(reviews ?? []).map((r) => (
                <li key={r.id}>
                  {t('historyLine', {
                    stage: t(r.stage === 'data' ? 'stageData' : 'stageExpert'),
                    decision: t(`decision.${r.decision}`),
                    revision: r.revision,
                    time: format.dateTime(new Date(r.decided_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
                  {r.outcome ? ` · ${s(`outcome.${r.outcome}`)}` : ''}
                  {r.note ? ` · ${r.note}` : ''}
                </li>
              ))}
            </ul>
          </section>
        )}

        <RevisionHistory revisions={(revisions ?? []) as RevisionRow[]} />

        {canReview(roles) && (
          <ReviewControls
            runId={run.id}
            programId={run.program_id}
            samples={samples ?? []}
            requests={(requests ?? []) as RequestRow[]}
            audits={(audits ?? []) as AuditRow[]}
            dispute={((disputes ?? [])[0] ?? null) as DisputeRow | null}
          />
        )}

        {dataStage && canReview(roles) && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('dataReview')}</h2>
            {openAudit && (
              <p role="status" className="text-dense text-bad">
                {t('controls.auditBlocks')}
              </p>
            )}
            <DecisionForm
              runId={run.id}
              revision={run.revision}
              stage="data"
              proposed={run.proposed_outcome}
              fields={fieldChoices}
            />
          </section>
        )}
        {expertStage && canVerifyAsExpert(roles) && (
          <>
            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('addAnnotation')}</h2>
              <AnnotationForm runId={run.id} evidence={evidenceChoices} />
            </section>
            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('expertVerification')}</h2>
              <DecisionForm
                runId={run.id}
                revision={run.revision}
                stage="expert"
                proposed={run.outcome ?? run.proposed_outcome}
              />
            </section>
          </>
        )}
        {expertStage && !canVerifyAsExpert(roles) && (
          <p className="text-body text-ink-muted">{t('waitingExpert')}</p>
        )}
      </div>
    </>
  );
}

/**
 * What Claude noticed about a photo (spec: AI-assisted review). Claude flags; people decide: with no
 * review (Claude down or not configured), the reviewer looks at the photo as usual (QA-012).
 */
async function AiNote({
  review,
}: {
  review: { status: string; result: unknown; detail: string; model: string } | null;
}) {
  const t = await getTranslations('Work.review.ai');
  if (!review) return <span className="max-w-64 text-caption text-ink-muted">{t('pending')}</span>;
  if (review.status !== 'completed')
    return (
      <span className="max-w-64 text-caption text-ink-muted">
        {t('unavailable', { detail: review.detail })}
      </span>
    );
  const r = (review.result ?? {}) as {
    label_visible?: boolean;
    label_matches?: boolean | null;
    visible_changes?: string[];
    image_problems?: string[];
    summary?: string;
  };
  const notes = [
    r.label_visible === false
      ? t('labelHidden')
      : r.label_matches === false
        ? t('labelMismatch')
        : t('labelOk'),
    ...(r.visible_changes?.length ? [t('changes', { list: r.visible_changes.join(', ') })] : []),
    ...(r.image_problems?.length ? [t('problems', { list: r.image_problems.join(', ') })] : []),
  ];
  return (
    <span className="flex max-w-64 flex-col text-caption text-ink-muted">
      <span className="font-medium text-ink">{t('title', { model: review.model })}</span>
      {r.summary && <span>{r.summary}</span>}
      {notes.map((n) => (
        <span key={n}>{n}</span>
      ))}
    </span>
  );
}
