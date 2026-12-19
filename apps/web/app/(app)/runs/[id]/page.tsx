import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { GuidelinesGate } from '@/components/work/guidelines-gate';
import { Badge } from '@/components/ui/badge';
import { Measure } from '@/components/ui/measure';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ActionButtonCommit } from './commit';
import { OutcomeForm } from './outcome-form';
import { IncidentForm } from './incident-form';
import { RunPhotos } from './run-photos';
import { RunProgress } from '@/components/work/run-progress';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { reassignRun } from '@/lib/work/custody-actions';
import { EquipmentWarnings } from '@/components/work/equipment-warnings';
import { RunEquipment } from '@/components/work/run-equipment';
import { EquipmentCheck } from '@/components/work/equipment-check';
import { SupervisorCheck } from '@/components/work/supervisor-check';
import { loadChargeableLots, loadIngredients } from '@/lib/work/batch';
import { ProductionForm, type Instrument, type ProductionVariable } from './production-form';
import { RunSteps, type RunStep, type RunStepRecord } from './run-steps';
import { stepNeedsRecord } from '@/lib/work/steps';
import { InstrumentUpload } from './instrument-upload';
import { InstrumentFiles, type InstrumentFileRow, type SeriesRow } from './instrument-files';
import { canDesign, datafieldRoles } from '@/lib/work/staff';
import { correctMeasurement, openDispute } from '@/lib/work/review-actions';
import { RevisionHistory, type RevisionRow } from '../../review/[id]/controls';
import { requireActiveUser } from '@/lib/auth/session';
import { OUTCOME_TONE, QUALITY_TONE } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';
import { FORM_VARIABLE_COLUMNS, toFormVariable } from '@/lib/work/form-variables';

/** A run for the manufacturer: commit, log production (target vs actual), labels, outcome. */
export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.run');
  const fields = await getTranslations('Work.fields');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'id, code, stage, quality_status, expert_status, outcome, proposed_outcome, assigned_to, committed_at, currency, produced_at, production_verified_at, closed_early_at, protocol_version_id, program_id, assignments ( organization_id ), programs ( code, name, program_type ), design_conditions ( code, label, targets, formula )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run) notFound();
  // Run-level photos (production and incidents) and the photography protocol for the camera.
  const [{ data: runPhotos }, { data: protocol }, { data: locationWanted }] = await Promise.all([
    supabase
      .from('evidence')
      .select('id, incident_evidence ( incident_id )')
      .eq('run_id', id)
      .is('sample_id', null)
      .is('observation_id', null)
      .eq('status', 'received'),
    supabase
      .from('protocol_versions')
      .select('photo_protocol')
      .eq('id', run.protocol_version_id)
      .maybeSingle(),
    supabase.rpc('run_location_wanted', { p_run: id }),
  ]);
  const withLocation = locationWanted === true;
  const productionPhotos = (runPhotos ?? []).filter((e) => e.incident_evidence === null).length;
  const photoProtocol = protocol?.photo_protocol ?? '';
  const org = run.assignments?.organization_id;
  const roles = user.memberships.find((m) => m.organizationId === org)?.roles ?? [];
  const canCommit = roles.includes('company_owner') || roles.includes('supervisor');
  const synthetic = run.programs?.program_type !== 'real';

  const [
    { data: variables },
    { data: measurements },
    { data: samples },
    { data: agreement },
    { data: incidents },
    { data: members },
    { data: equipment },
    { data: files },
    { data: series },
    { data: numericVariables },
    { data: qualification },
    { data: revisions },
    { data: disputes },
  ] = await Promise.all([
    supabase
      .from('variables')
      .select(FORM_VARIABLE_COLUMNS)
      .eq('protocol_version_id', run.protocol_version_id)
      .in('stage', ['setup', 'production'])
      .order('sort_order'),
    supabase
      .from('measurements')
      .select(
        'id, variable_id, target_value, value_number, value_boolean, value_text, unit, note, outside_tolerance, out_of_expected_range, equipment_calibrated, equipment ( name )',
      )
      .eq('run_id', id)
      .is('observation_id', null)
      .is('superseded_by', null),
    supabase
      .from('samples')
      .select(
        'id, code, status, storage_condition, observations ( kind, status, window_start, window_end, late_until )',
      )
      .eq('run_id', id)
      .order('sample_number'),
    supabase
      .from('agreements')
      .select('id, agreement_acceptances ( id )')
      .eq('program_id', run.program_id)
      .eq('organization_id', org ?? '')
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('incidents')
      .select(
        'id, what_happened, actions_taken, safety_stop, reported_at, incident_evidence ( evidence_id )',
      )
      .eq('run_id', id)
      .order('reported_at', { ascending: false }),
    // People of this company who can be given the run (supervisors reassign it).
    supabase
      .from('memberships')
      .select('user_id, status, profiles ( email, full_name ), membership_roles ( role )')
      .eq('organization_id', org ?? '')
      .eq('status', 'active'),
    // M9: the company's instruments, files attached to the run and the series parsed from them.
    supabase
      .from('equipment')
      .select('id, name, calibration_certificate, calibration_valid_until')
      .eq('organization_id', org ?? '')
      .is('retired_at', null)
      .order('name'),
    supabase
      .from('instrument_files')
      .select(
        'id, file_name, status, status_detail, equipment_id, created_at, clock_offset_s, equipment ( name )',
      )
      .eq('run_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('measurement_series')
      .select(
        'id, instrument_file_id, reading_count, min_value, max_value, mean_value, target_value, tolerance, seconds_outside_tolerance, peak_deviation, equipment_calibrated, started_at, ended_at, variables ( name, unit )',
      )
      .eq('run_id', id),
    supabase
      .from('variables')
      .select('key, name')
      .eq('protocol_version_id', run.protocol_version_id)
      .in('data_type', ['number', 'integer'])
      .order('sort_order'),
    supabase
      .from('program_qualifications')
      .select('status')
      .eq('program_id', run.program_id)
      .eq('organization_id', org ?? '')
      .maybeSingle(),
    supabase
      .from('revisions')
      .select('id, old_value, new_value, reason, created_at, variables ( name )')
      .eq('run_id', id)
      .order('created_at'),
    supabase
      .from('disputes')
      .select('id, reason, status, decision_note')
      .eq('run_id', id)
      .order('opened_at', { ascending: false })
      .limit(1),
  ]);
  // The batch sheet (decision 0006): this condition's recipe and the company's chargeable lots;
  // the run's steps and what has been recorded at them (ADR 0009).
  const [ingredients, lots, { data: steps }, { data: stepRecords }] = await Promise.all([
    loadIngredients(supabase, run.protocol_version_id, run.design_conditions?.formula),
    run.stage === 'committed' && org ? loadChargeableLots(supabase, org) : Promise.resolve([]),
    supabase
      .from('process_steps')
      .select(
        'id, step_number, title, instruction, timed, planned_seconds, variable_keys, photo_required, video_required',
      )
      .eq('protocol_version_id', run.protocol_version_id)
      .order('step_number'),
    supabase
      .from('run_step_records')
      .select(
        'step_id, started_at, ended_at, device_offset_ms, note, run_step_evidence ( evidence ( kind ) )',
      )
      .eq('run_id', id),
  ]);
  const runSteps: RunStep[] = steps ?? [];
  const stepRecordRows: RunStepRecord[] = (stepRecords ?? []).map((r) => {
    const kinds = (r.run_step_evidence ?? []).map((x) => x.evidence?.kind);
    return {
      step_id: r.step_id,
      started_at: r.started_at,
      ended_at: r.ended_at,
      device_offset_ms: r.device_offset_ms,
      note: r.note,
      photos: kinds.filter((k) => k === 'photo').length,
      videos: kinds.filter((k) => k === 'video').length,
    };
  });
  const stepKeys = new Set(runSteps.flatMap((x) => x.variable_keys));
  const stepsToRecord = runSteps.filter(
    (x) => stepNeedsRecord(x) && !(stepRecords ?? []).some((r) => r.step_id === x.id),
  ).length;
  const today = new Date().toISOString().slice(0, 10);
  const instruments: Instrument[] = (equipment ?? []).map((e) => ({
    id: e.id,
    name: e.name,
    calibrated:
      Boolean(e.calibration_certificate) &&
      e.calibration_valid_until !== null &&
      e.calibration_valid_until >= today,
  }));
  const canMap = canDesign(datafieldRoles(user));
  const paused = qualification !== null && qualification.status !== 'passed';
  const assignable = (members ?? []).filter((m) =>
    m.membership_roles.some((r) => ['operator', 'supervisor', 'company_owner'].includes(r.role)),
  );
  const assignee = assignable.find((m) => m.user_id === run.assigned_to);
  const canRecord =
    roles.includes('operator') || roles.includes('supervisor') || roles.includes('company_owner');
  // The locked rate, only for those who may see earnings (QA-030).
  const { data: rateRows } = await supabase.rpc('run_rate', { p_run: id });
  const rate = rateRows?.[0]?.rate_minor ?? null;
  const canCorrect =
    canRecord && ['pending_review', 'needs_correction', 'verified'].includes(run.quality_status);
  // The reviewer's field-level instructions (spec: Needs correction with field-level instructions).
  const { data: lastReview } =
    run.quality_status === 'needs_correction'
      ? await supabase
          .from('reviews')
          .select('note, field_instructions')
          .eq('run_id', id)
          .eq('decision', 'needs_correction')
          .order('decided_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null };
  const instructions = (lastReview?.field_instructions ?? []) as {
    measurement_id: string;
    instruction: string;
  }[];
  const { data: instructed } =
    instructions.length > 0
      ? await supabase
          .from('measurements')
          .select('id, variables ( name ), observations ( day_offset, samples ( code ) )')
          .in(
            'id',
            instructions.map((i) => i.measurement_id),
          )
      : { data: [] };
  const fieldLabel = (measurementId: string) => {
    const m = (instructed ?? []).find((x) => x.id === measurementId);
    if (!m) return '';
    return m.observations
      ? t('correctField.at', {
          field: m.variables?.name ?? '',
          sample: m.observations.samples?.code ?? '',
          day: m.observations.day_offset ?? 0,
        })
      : t('correctField.production', { field: m.variables?.name ?? '' });
  };
  const dispute = (disputes ?? [])[0];
  const canDispute =
    roles.includes('company_owner') &&
    run.quality_status === 'invalid' &&
    dispute?.status !== 'open';
  const targets = (run.design_conditions?.targets ?? {}) as Record<string, number>;
  const allFormVariables: ProductionVariable[] = (variables ?? []).map((v) =>
    toFormVariable(v, targets),
  );
  // Values recorded at a step aren't asked again in the production log.
  const formVariables = allFormVariables.filter((v) => !stepKeys.has(v.key));
  const byVariable = new Map((measurements ?? []).map((m) => [m.variable_id, m]));
  const agreementAccepted = Boolean(agreement?.agreement_acceptances);

  return (
    <>
      <PageHeader
        title={t('title', { run: run.code ?? '', program: run.programs?.code ?? '' })}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <dt className="text-dense text-ink-muted">{t('condition')}</dt>
            <dd className="text-body">
              {run.design_conditions?.code} · {run.design_conditions?.label}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('stage')}</dt>
            <dd className="text-body">{t(`stages.${run.stage}`)}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{s('qualityHeading')}</dt>
            <dd>
              <Badge tone={QUALITY_TONE[run.quality_status]}>
                {s(`quality.${run.quality_status}`)}
              </Badge>
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{s('outcomeHeading')}</dt>
            <dd>
              {run.outcome ? (
                <Badge tone={OUTCOME_TONE[run.outcome]}>{s(`outcome.${run.outcome}`)}</Badge>
              ) : (
                <span className="text-body text-ink-muted">{t('notConfirmed')}</span>
              )}
            </dd>
          </div>
        </dl>

        {ingredients.length > 0 && (
          <p>
            <Link
              prefetch={false}
              className="text-body text-accent underline"
              href={`/runs/${run.id}/batch-sheet`}
            >
              {t('batchSheet')}
            </Link>
          </p>
        )}

        {run.closed_early_at && (
          <p role="status" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
            {t('closedEarly')}
          </p>
        )}

        {run.stage === 'planned' && !run.closed_early_at && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('commitHeading')}</h2>
            {!agreementAccepted ? (
              <p className="text-body text-ink-muted">
                {t('acceptFirst')}{' '}
                {agreement && (
                  <Link
                    prefetch={false}
                    className="text-accent underline"
                    href={`/agreements/${agreement.id}`}
                  >
                    {t('openAgreement')}
                  </Link>
                )}
              </p>
            ) : canCommit ? (
              <>
                <p className="text-body text-ink-muted">{t('commitHelp')}</p>
                <ActionButtonCommit runId={run.id} />
              </>
            ) : (
              <p className="text-body text-ink-muted">{t('commitOwnerOnly')}</p>
            )}
          </section>
        )}

        {run.stage !== 'planned' && rate !== null && run.currency && (
          <p className="text-dense text-ink-muted">
            {t('lockedTerms', {
              rate: format.number(rate / 100, {
                style: 'currency',
                currency: run.currency,
              }),
              time: format.dateTime(new Date(run.committed_at ?? ''), { dateStyle: 'medium' }),
            })}
            {synthetic && ` ${t('simulated')}`}
          </p>
        )}

        {run.stage !== 'planned' && !run.closed_early_at && <EquipmentWarnings runId={run.id} />}

        {run.stage !== 'planned' && (
          <RunEquipment
            runId={run.id}
            canAttach={canRecord && !run.closed_early_at && run.quality_status !== 'verified'}
          />
        )}

        {run.stage === 'committed' && !run.closed_early_at && (
          <EquipmentCheck
            runId={run.id}
            programId={run.program_id}
            orgId={org ?? null}
            canRecord={canRecord}
          />
        )}

        {run.stage === 'committed' && !run.closed_early_at && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('productionHeading')}</h2>
            {paused && (
              <p
                role="status"
                className="rounded-md border border-bad bg-surface p-4 text-body text-bad"
              >
                {t('paused')}
              </p>
            )}
            <GuidelinesGate versionId={run.protocol_version_id} userId={user.id}>
              {runSteps.length > 0 && (
                <div className="flex flex-col gap-3">
                  <h3 className="text-body font-semibold">{t('stepsHeading')}</h3>
                  <RunSteps
                    runId={run.id}
                    steps={runSteps}
                    records={stepRecordRows}
                    variables={allFormVariables}
                    userId={user.id}
                    photoProtocol={photoProtocol}
                    withLocation={withLocation}
                  />
                  {stepsToRecord > 0 && (
                    <p role="status" className="text-dense text-ink-muted">
                      {t('stepsFirst', { count: stepsToRecord })}
                    </p>
                  )}
                </div>
              )}
              <ProductionForm
                runId={run.id}
                variables={formVariables}
                instruments={instruments}
                ingredients={ingredients}
                lots={lots}
                userId={user.id}
              />
            </GuidelinesGate>
          </section>
        )}

        {lastReview && (
          <section
            aria-labelledby="corrections-asked"
            className="flex flex-col gap-2 rounded-md border border-warn bg-warn-tint p-4"
          >
            <h2 id="corrections-asked" className="text-title font-semibold">
              {t('correctField.title')}
            </h2>
            {lastReview.note && <p className="text-body">{lastReview.note}</p>}
            {instructions.length > 0 && (
              <ul className="flex flex-col gap-1 text-body" aria-label={t('correctField.title')}>
                {instructions.map((i) => (
                  <li key={i.measurement_id}>
                    <span className="font-medium">{fieldLabel(i.measurement_id)}:</span>{' '}
                    {i.instruction}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {run.stage === 'produced' && (
          <>
            {runSteps.length > 0 && (
              <section aria-labelledby="run-steps" className="flex flex-col gap-3">
                <h2 id="run-steps" className="text-title font-semibold">
                  {t('stepsHeading')}
                </h2>
                <RunSteps
                  runId={run.id}
                  steps={runSteps}
                  records={stepRecordRows}
                  variables={allFormVariables}
                />
              </section>
            )}
            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('productionHeading')}</h2>
              {run.production_verified_at && (
                <p>
                  <Badge tone="ok">{t('productionVerified')}</Badge>
                </p>
              )}
              <p className="text-dense text-ink-muted">
                {t('producedAt', {
                  time: format.dateTime(new Date(run.produced_at ?? ''), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }),
                })}
              </p>
              <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
                {(variables ?? []).map((v) => {
                  const m = byVariable.get(v.id);
                  return (
                    <li
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                    >
                      <span className="text-body">{v.name}</span>
                      <span className="flex flex-wrap items-center gap-2 text-body tabular-nums">
                        {m?.target_value !== null && m?.target_value !== undefined && (
                          <span className="text-ink-muted">
                            {t('target')}{' '}
                            <Measure value={String(m.target_value)} unit={v.unit ?? ''} />
                          </span>
                        )}
                        <span>
                          {t('actual')}{' '}
                          {m?.value_number !== null && m?.value_number !== undefined ? (
                            <Measure value={String(m.value_number)} unit={v.unit ?? ''} />
                          ) : (
                            (m?.value_text ??
                            (typeof m?.value_boolean === 'boolean'
                              ? fields(m.value_boolean ? 'yes' : 'no')
                              : ''))
                          )}
                        </span>
                        {m?.equipment?.name && (
                          <span className="text-dense text-ink-muted">
                            {t('readWith', { name: m.equipment.name })}
                          </span>
                        )}
                        {m?.equipment_calibrated === false && (
                          <Badge tone="warn">{t('notCalibrated')}</Badge>
                        )}
                        {m?.outside_tolerance && <Badge tone="warn">{t('deviation')}</Badge>}
                        {m?.out_of_expected_range && <Badge tone="warn">{t('outOfRange')}</Badge>}
                      </span>
                      {m?.note && <p className="w-full text-dense text-ink-muted">{m.note}</p>}
                      {m && canCorrect && (
                        <details className="w-full">
                          <summary className="min-h-11 cursor-pointer py-2 text-dense font-medium text-accent">
                            {t('correct.open', { name: v.name })}
                          </summary>
                          <ActionForm action={correctMeasurement} submitLabel={t('correct.submit')}>
                            <Hidden
                              values={{
                                measurementId: m.id,
                                runId: run.id,
                                numeric: String(m.value_number !== null),
                              }}
                            />
                            <div className="grid gap-3 md:grid-cols-2">
                              <TextInput
                                label={t('correct.value', { name: v.name })}
                                name="value"
                                inputMode={m.value_number !== null ? 'decimal' : undefined}
                                required
                              />
                              <TextInput label={t('correct.note', { name: v.name })} name="note" />
                            </div>
                            <TextArea
                              label={t('correct.reason', { name: v.name })}
                              name="reason"
                              required
                            />
                          </ActionForm>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            <SupervisorCheck runId={run.id} canCheck={canCommit} canRecord={canRecord} />

            <RevisionHistory revisions={(revisions ?? []) as RevisionRow[]} />

            {(canDispute || dispute) && (
              <section aria-labelledby="dispute" className="flex flex-col gap-3">
                <h2 id="dispute" className="text-title font-semibold">
                  {t('dispute.title')}
                </h2>
                {dispute && (
                  <p className="text-body">
                    <Badge
                      tone={
                        dispute.status === 'open'
                          ? 'warn'
                          : dispute.status === 'upheld'
                            ? 'ok'
                            : 'neutral'
                      }
                    >
                      {t(`dispute.status.${dispute.status}`)}
                    </Badge>{' '}
                    {dispute.decision_note || dispute.reason}
                  </p>
                )}
                {canDispute && (
                  <ActionForm action={openDispute} submitLabel={t('dispute.submit')}>
                    <Hidden values={{ runId: run.id }} />
                    <p className="text-dense text-ink-muted">{t('dispute.help')}</p>
                    <TextArea label={t('dispute.reason')} name="reason" required />
                  </ActionForm>
                )}
              </section>
            )}

            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('samplesHeading')}</h2>
              <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
                {(samples ?? []).map((x) => (
                  <li key={x.id}>
                    <Link
                      prefetch={false}
                      href={`/samples/${x.id}`}
                      className="flex min-h-12 items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                    >
                      <span className="font-mono text-body">{x.code}</span>
                      <Badge tone={x.status === 'active' ? 'ok' : 'warn'}>
                        {t(`sampleStatus.${x.status}`)}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3">
                <a
                  className="inline-flex h-12 items-center rounded-sm border border-rule-strong bg-surface px-5 text-body font-medium hover:bg-surface-sunken"
                  href={`/runs/${run.id}/labels`}
                >
                  {t('printLabels')}
                </a>
                <a
                  className="inline-flex h-12 items-center rounded-sm border border-rule-strong bg-surface px-5 text-body font-medium hover:bg-surface-sunken"
                  href={`/runs/${run.id}/labels?download=1`}
                >
                  {t('downloadLabels')}
                </a>
                <Link
                  prefetch={false}
                  className="inline-flex h-12 items-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent hover:bg-accent-hover"
                  href="/scan"
                >
                  {t('scanLabels')}
                </Link>
              </div>
              {(canCommit || !canRecord) && (
                <form
                  method="get"
                  action={`/runs/${run.id}/labels`}
                  className="flex flex-wrap items-end gap-3"
                >
                  <label className="flex flex-col gap-1 text-dense font-medium">
                    {t('reprintWhat')}
                    <select
                      name="label"
                      className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal lg:h-11"
                    >
                      <option value="pdf">{t('reprintSheet')}</option>
                      {(samples ?? []).map((x) => (
                        <option key={x.id} value={x.code}>
                          {t('reprintQr', { sample: x.code.split('-').pop() ?? x.code })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-dense font-medium">
                    {t('reprintReason')}
                    <input
                      name="reason"
                      required={canCommit}
                      className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal lg:h-11"
                    />
                  </label>
                  <button
                    type="submit"
                    className="h-11 rounded-sm border border-rule-strong bg-surface px-4 text-dense font-medium lg:h-10"
                  >
                    {t('reprint')}
                  </button>
                </form>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('outcomeHeading')}</h2>
              <p className="text-dense text-ink-muted">{t('outcomeHelp')}</p>
              <OutcomeForm runId={run.id} current={run.proposed_outcome} />
            </section>
          </>
        )}

        {run.stage === 'produced' && (
          <section aria-labelledby="progress" className="flex flex-col gap-3">
            <h2 id="progress" className="text-title font-semibold">
              {t('progressTitle')}
            </h2>
            <RunProgress
              now={new Date()}
              input={{
                stage: run.stage,
                qualityStatus: run.quality_status,
                expertStatus: run.expert_status,
                samples: samples ?? [],
                observations: (samples ?? []).flatMap((x) =>
                  x.observations.map((o) => ({
                    kind: o.kind,
                    status: o.status,
                    windowStart: o.window_start,
                    windowEnd: o.window_end,
                    lateUntil: o.late_until,
                  })),
                ),
              }}
            />
          </section>
        )}

        {run.committed_at && (
          <section aria-labelledby="instruments" className="flex flex-col gap-3">
            <h2 id="instruments" className="text-title font-semibold">
              {t('instrumentsTitle')}
            </h2>
            <p className="text-dense text-ink-muted">{t('instrumentsHelp')}</p>
            <InstrumentFiles
              runId={run.id}
              programId={run.program_id}
              files={(files ?? []) as InstrumentFileRow[]}
              series={(series ?? []) as SeriesRow[]}
              canMap={canMap}
              numericVariables={numericVariables ?? []}
              canSetClock={canRecord && run.quality_status !== 'verified'}
            />
            {canRecord && (run.stage === 'committed' || run.stage === 'produced') && (
              <InstrumentUpload runId={run.id} instruments={instruments} />
            )}
          </section>
        )}

        {run.committed_at && (
          <section aria-labelledby="production-photos" className="flex flex-col gap-3">
            <h2 id="production-photos" className="text-title font-semibold">
              {t('photos.title')}
            </h2>
            <p className="text-dense text-ink-muted">{t('photos.help')}</p>
            <p className="text-body" data-testid="production-photo-count">
              {t('photos.count', { count: productionPhotos })}
            </p>
            {canRecord && (run.stage === 'committed' || run.stage === 'produced') && (
              <RunPhotos runId={run.id} photoProtocol={photoProtocol} withLocation={withLocation} />
            )}
          </section>
        )}

        {run.committed_at && (
          <section aria-labelledby="incidents" className="flex flex-col gap-3">
            <h2 id="incidents" className="text-title font-semibold">
              {t('incident.title')}
            </h2>
            <p className="text-dense text-ink-muted">{t('incident.help')}</p>
            {(incidents ?? []).length > 0 && (
              <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
                {(incidents ?? []).map((i) => (
                  <li key={i.id} className="flex flex-col gap-1 px-4 py-3">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body">{i.what_happened}</span>
                      {i.safety_stop && <Badge tone="bad">{t('incident.safetyBadge')}</Badge>}
                    </span>
                    {i.actions_taken && (
                      <span className="text-dense text-ink-muted">{i.actions_taken}</span>
                    )}
                    {i.incident_evidence.length > 0 && (
                      <span className="text-dense">
                        {t('incident.photos', { count: i.incident_evidence.length })}
                      </span>
                    )}
                    <span className="text-dense text-ink-muted">
                      {format.dateTime(new Date(i.reported_at), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {canRecord && (
              <details className="rounded-md border border-rule bg-surface p-4">
                <summary className="min-h-11 cursor-pointer text-body font-medium">
                  {t('incident.open')}
                </summary>
                <div className="pt-3">
                  <IncidentForm
                    runId={run.id}
                    photoProtocol={photoProtocol}
                    withLocation={withLocation}
                  />
                </div>
              </details>
            )}
          </section>
        )}

        {canCommit && (
          <section aria-labelledby="assign" className="flex flex-col gap-3">
            <h2 id="assign" className="text-title font-semibold">
              {t('assign.title')}
            </h2>
            <p className="text-dense text-ink-muted">
              {assignee
                ? t('assign.current', {
                    name: assignee.profiles?.full_name || assignee.profiles?.email || '',
                  })
                : t('assign.nobody')}
            </p>
            <ActionForm action={reassignRun} submitLabel={t('assign.button')}>
              <Hidden values={{ runId: run.id }} />
              <Select
                label={t('assign.person')}
                name="userId"
                defaultValue={run.assigned_to ?? ''}
                options={[
                  { value: '', label: t('assign.none') },
                  ...assignable.map((m) => ({
                    value: m.user_id,
                    label: m.profiles?.full_name || m.profiles?.email || m.user_id,
                  })),
                ]}
              />
            </ActionForm>
          </section>
        )}
      </div>
    </>
  );
}
