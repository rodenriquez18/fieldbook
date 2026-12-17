import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { formatDuration } from '@/lib/work/steps';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { EquipmentWarnings } from '@/components/work/equipment-warnings';
import { loadChargeableLots, loadIngredients } from '@/lib/work/batch';
import { ChargeCorrection } from './charge-correction';
import { PrintButton } from './print-button';

/**
 * The batch sheet (work order) of one run (decision 0006): the recipe for the run's condition with
 * the amount actually charged and the supplier lot of each ingredient, the numbered process steps
 * on Tenkara-approved equipment, and the QC checks (production values against their limits).
 * Printable; before production it is the work order to follow.
 */
export default async function BatchSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.batch');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'id, code, stage, quality_status, produced_at, committed_at, protocol_version_id, assignments ( organization_id, organizations ( code ) ), programs ( code, name, program_type ), design_conditions ( code, label, formula, targets ), protocol_versions ( version )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run) notFound();
  const org = run.assignments?.organization_id ?? null;
  const roles = user.memberships.find((m) => m.organizationId === org)?.roles ?? [];
  const canRecord = ['operator', 'supervisor', 'company_owner'].some((r) =>
    roles.includes(r as (typeof roles)[number]),
  );
  const canCorrect =
    canRecord && ['pending_review', 'needs_correction', 'verified'].includes(run.quality_status);

  const [ingredients, charges, steps, variables, measurements, lots] = await Promise.all([
    loadIngredients(supabase, run.protocol_version_id, run.design_conditions?.formula),
    supabase
      .from('batch_charges')
      .select(
        'id, ingredient_id, formula_quantity, quantity, unit, lot_number, outside_tolerance, note, correction_reason, superseded_by, created_at, material_receipts ( source, supplier_name, received_on )',
      )
      .eq('run_id', id)
      .order('created_at'),
    supabase
      .from('process_steps')
      .select(
        'id, step_number, instruction, title, timed, planned_seconds, variable_keys, equipment_required, photo_required, video_required, approved_equipment ( name, model )',
      )
      .eq('protocol_version_id', run.protocol_version_id)
      .order('step_number'),
    supabase
      .from('variables')
      .select('id, key, name, unit, target, tolerance, expected_min, expected_max, data_type')
      .eq('protocol_version_id', run.protocol_version_id)
      .in('stage', ['setup', 'production'])
      .neq('data_type', 'photo')
      .order('sort_order'),
    supabase
      .from('measurements')
      .select('variable_id, value_number, value_boolean, value_text, unit')
      .eq('run_id', id)
      .is('observation_id', null)
      .is('superseded_by', null),
    canCorrect && org ? loadChargeableLots(supabase, org) : Promise.resolve([]),
  ]);
  const all = charges.data ?? [];
  const current = new Map(
    all.filter((c) => c.superseded_by === null).map((c) => [c.ingredient_id, c]),
  );
  const corrected = all.filter((c) => c.superseded_by !== null);
  const targets = (run.design_conditions?.targets ?? {}) as Record<string, unknown>;
  const result = new Map((measurements.data ?? []).map((m) => [m.variable_id, m]));
  const show = (m: {
    value_number: number | null;
    value_boolean: boolean | null;
    value_text: string | null;
    unit: string | null;
  }) =>
    m.value_number !== null
      ? `${m.value_number}${m.unit ? ` ${m.unit}` : ''}`
      : m.value_boolean !== null
        ? m.value_boolean
          ? t('yes')
          : t('no')
        : (m.value_text ?? '');
  const range = (min: number | null, max: number | null) =>
    min === null && max === null ? '—' : `${min ?? '…'} – ${max ?? '…'}`;

  return (
    <>
      <PageHeader
        title={t('pageTitle', { code: run.code ?? '' })}
        actions={
          <div className="flex shrink-0 items-center gap-3">
            {run.programs?.program_type !== 'real' && <SyntheticMarker label={s('synthetic')} />}
            <PrintButton label={t('print')} />
          </div>
        }
      />
      <div className="flex max-w-[1000px] flex-col gap-8 px-4 py-6 md:px-8 print:px-0">
        <p className="print:hidden">
          <Link
            prefetch={false}
            className="text-body text-accent underline"
            href={`/runs/${run.id}`}
          >
            {t('backToRun')}
          </Link>
        </p>
        <dl className="grid gap-3 text-body sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-dense text-ink-muted">{t('program')}</dt>
            <dd>
              {run.programs?.code} · {run.programs?.name}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('condition')}</dt>
            <dd>
              {run.design_conditions?.code}
              {run.design_conditions?.label ? ` · ${run.design_conditions.label}` : ''} ·{' '}
              {t('protocolVersion', { version: run.protocol_versions?.version ?? 1 })}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('manufacturer')}</dt>
            <dd>{run.assignments?.organizations?.code ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('produced')}</dt>
            <dd>
              {run.produced_at
                ? format.dateTime(new Date(run.produced_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : t('notYet')}
            </dd>
          </div>
        </dl>

        <section aria-labelledby="ingredients" className="flex flex-col gap-3">
          <h2 id="ingredients" className="text-title font-semibold">
            {t('ingredients')}
          </h2>
          <div className="overflow-x-auto rounded-md border border-rule bg-surface">
            <table className="w-full text-dense max-md:block">
              <thead className="bg-surface-sunken text-left max-md:hidden">
                <tr>
                  <th className="px-3 py-2">{t('ingredient')}</th>
                  <th className="px-3 py-2">{t('formulaColumn')}</th>
                  <th className="px-3 py-2">{t('chargedColumn')}</th>
                  <th className="px-3 py-2">{t('lotColumn')}</th>
                  <th className="px-3 py-2">{t('sourceColumn')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule max-md:block">
                {ingredients.map((i) => {
                  const c = current.get(i.id);
                  const receipt = c?.material_receipts;
                  return (
                    <tr
                      key={i.id}
                      data-testid={`charge-${i.key}`}
                      className="max-md:block max-md:py-2"
                    >
                      <td
                        data-label={t('ingredient')}
                        className="px-3 py-2 align-top max-md:block max-md:py-1 max-md:before:block max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]"
                      >
                        <span className="font-medium">{i.name}</span>
                        {i.specification && (
                          <span className="block text-ink-muted">{i.specification}</span>
                        )}
                      </td>
                      <td
                        data-label={t('formulaColumn')}
                        className="px-3 py-2 align-top tabular-nums max-md:block max-md:py-1 max-md:before:block max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]"
                      >
                        {i.formulaQuantity} {i.unit}
                        {i.tolerancePct !== null && (
                          <span className="block text-ink-muted">± {i.tolerancePct} %</span>
                        )}
                      </td>
                      <td
                        data-label={t('chargedColumn')}
                        className="px-3 py-2 align-top tabular-nums max-md:block max-md:py-1 max-md:before:block max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]"
                      >
                        {c ? (
                          <>
                            {c.quantity} {c.unit}{' '}
                            {c.outside_tolerance && <Badge tone="warn">{t('outside')}</Badge>}
                            {c.note && <span className="block text-ink-muted">{c.note}</span>}
                          </>
                        ) : (
                          <span className="text-ink-muted">{t('blank')}</span>
                        )}
                      </td>
                      <td
                        data-label={t('lotColumn')}
                        className="px-3 py-2 align-top font-mono max-md:block max-md:py-1 max-md:before:block max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]"
                      >
                        {c?.lot_number ?? ''}
                      </td>
                      <td
                        data-label={t('sourceColumn')}
                        className="px-3 py-2 align-top max-md:block max-md:py-1 max-md:before:block max-md:before:text-ink-muted max-md:before:content-[attr(data-label)]"
                      >
                        {receipt
                          ? t('receipt', {
                              from:
                                receipt.source === 'tenkara' ? 'Tenkara' : receipt.supplier_name,
                              date: receipt.received_on,
                            })
                          : c
                            ? t('noReceipt')
                            : ''}
                        {c && canCorrect && (
                          <div className="mt-2 print:hidden">
                            <ChargeCorrection
                              chargeId={c.id}
                              runId={run.id}
                              name={i.name}
                              unit={i.unit}
                              lots={lots}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {corrected.length > 0 && (
            <details className="text-dense">
              <summary className="cursor-pointer text-accent">
                {t('corrections', { count: corrected.length })}
              </summary>
              <ul className="mt-2 flex flex-col gap-1">
                {all
                  .filter((c) => c.correction_reason !== null)
                  .map((c) => (
                    <li key={c.id}>
                      {ingredients.find((i) => i.id === c.ingredient_id)?.name}: {c.quantity}{' '}
                      {c.unit}, {c.lot_number} — {c.correction_reason}
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </section>

        <section aria-labelledby="steps" className="flex flex-col gap-3">
          <h2 id="steps" className="text-title font-semibold">
            {t('steps')}
          </h2>
          {(steps.data ?? []).length === 0 ? (
            <p className="text-dense text-ink-muted">{t('noSteps')}</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {(steps.data ?? []).map((st) => (
                <li key={st.id} className="flex gap-3 text-body">
                  <span className="w-6 shrink-0 font-semibold tabular-nums">{st.step_number}.</span>
                  <span>
                    {st.title && <span className="font-semibold">{st.title}: </span>}
                    {st.instruction}
                    {(st.timed ||
                      st.planned_seconds !== null ||
                      st.variable_keys.length > 0 ||
                      st.photo_required ||
                      st.video_required) && (
                      <span className="block text-dense text-ink-muted">
                        {[
                          st.timed ? t('stepTimed') : null,
                          st.photo_required ? t('stepPhoto') : null,
                          st.video_required ? t('stepVideo') : null,
                          st.planned_seconds !== null
                            ? t('stepPlanned', { time: formatDuration(st.planned_seconds) })
                            : null,
                          st.variable_keys.length > 0
                            ? t('stepRecords', { count: st.variable_keys.length })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                    {st.approved_equipment && (
                      <span className="block text-dense text-ink-muted">
                        {t(st.equipment_required ? 'requiresEquipment' : 'onEquipment', {
                          name: [st.approved_equipment.name, st.approved_equipment.model]
                            .filter(Boolean)
                            .join(' '),
                        })}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <EquipmentWarnings runId={run.id} />

        <section aria-labelledby="qc" className="flex flex-col gap-3">
          <h2 id="qc" className="text-title font-semibold">
            {t('qc')}
          </h2>
          <div className="overflow-x-auto rounded-md border border-rule bg-surface">
            <table className="w-full text-dense">
              <thead className="bg-surface-sunken text-left">
                <tr>
                  <th className="px-3 py-2">{t('check')}</th>
                  <th className="px-3 py-2">{t('targetColumn')}</th>
                  <th className="px-3 py-2">{t('limits')}</th>
                  <th className="px-3 py-2">{t('resultColumn')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {(variables.data ?? []).map((v) => {
                  const target = targets[v.key] ?? v.target;
                  const m = result.get(v.id);
                  return (
                    <tr key={v.id}>
                      <td className="px-3 py-2">{v.name}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {target === null || target === undefined
                          ? '—'
                          : `${String(target)}${v.unit ? ` ${v.unit}` : ''}${v.tolerance !== null ? ` ± ${v.tolerance}` : ''}`}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {range(v.expected_min, v.expected_max)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{m ? show(m) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
