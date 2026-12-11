import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Measure } from '@/components/ui/measure';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ActionButtonCommit } from './commit';
import { OutcomeForm } from './outcome-form';
import { ProductionForm, type ProductionVariable } from './production-form';
import { requireActiveUser } from '@/lib/auth/session';
import { OUTCOME_TONE, QUALITY_TONE } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';

/** A run for the manufacturer: commit, log production (target vs actual), labels, outcome. */
export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.run');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'id, code, stage, quality_status, outcome, proposed_outcome, committed_at, rate_minor, currency, produced_at, protocol_version_id, program_id, assignments ( organization_id ), programs ( code, name, program_type ), design_conditions ( code, label, targets )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run) notFound();
  const org = run.assignments?.organization_id;
  const roles = user.memberships.find((m) => m.organizationId === org)?.roles ?? [];
  const canCommit = roles.includes('company_owner') || roles.includes('supervisor');
  const synthetic = run.programs?.program_type !== 'real';

  const [{ data: variables }, { data: measurements }, { data: samples }, { data: agreement }] =
    await Promise.all([
      supabase
        .from('variables')
        .select(
          'id, key, name, data_type, unit, target, tolerance, expected_min, expected_max, hard_min, hard_max, choices, stage, sort_order',
        )
        .eq('protocol_version_id', run.protocol_version_id)
        .in('stage', ['setup', 'production'])
        .neq('data_type', 'photo')
        .order('sort_order'),
      supabase
        .from('measurements')
        .select(
          'id, variable_id, target_value, value_number, value_boolean, value_text, unit, note, outside_tolerance, out_of_expected_range',
        )
        .eq('run_id', id)
        .is('observation_id', null),
      supabase
        .from('samples')
        .select('id, code, status, storage_condition')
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
    ]);
  const targets = (run.design_conditions?.targets ?? {}) as Record<string, number>;
  const formVariables: ProductionVariable[] = (variables ?? []).map((v) => ({
    key: v.key,
    name: v.name,
    dataType: v.data_type,
    unit: v.unit,
    target: targets[v.key] ?? v.target,
    tolerance: v.tolerance,
    expectedMin: v.expected_min,
    expectedMax: v.expected_max,
    hardMin: v.hard_min,
    hardMax: v.hard_max,
    choices: v.choices,
  }));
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

        {run.stage === 'planned' && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('commitHeading')}</h2>
            {!agreementAccepted ? (
              <p className="text-body text-ink-muted">
                {t('acceptFirst')}{' '}
                {agreement && (
                  <Link className="text-accent underline" href={`/agreements/${agreement.id}`}>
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

        {run.stage !== 'planned' && run.rate_minor !== null && run.currency && (
          <p className="text-dense text-ink-muted">
            {t('lockedTerms', {
              rate: format.number(run.rate_minor / 100, {
                style: 'currency',
                currency: run.currency,
              }),
              time: format.dateTime(new Date(run.committed_at ?? ''), { dateStyle: 'medium' }),
            })}
            {synthetic && ` ${t('simulated')}`}
          </p>
        )}

        {run.stage === 'committed' && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('productionHeading')}</h2>
            <ProductionForm runId={run.id} variables={formVariables} />
          </section>
        )}

        {run.stage === 'produced' && (
          <>
            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('productionHeading')}</h2>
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
                            (m?.value_text ?? String(m?.value_boolean ?? ''))
                          )}
                        </span>
                        {m?.outside_tolerance && <Badge tone="warn">{t('deviation')}</Badge>}
                        {m?.out_of_expected_range && <Badge tone="warn">{t('outOfRange')}</Badge>}
                      </span>
                      {m?.note && <p className="w-full text-dense text-ink-muted">{m.note}</p>}
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('samplesHeading')}</h2>
              <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
                {(samples ?? []).map((x) => (
                  <li key={x.id}>
                    <Link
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
                <Link
                  className="inline-flex h-12 items-center rounded-sm bg-accent px-5 text-body font-medium text-on-accent hover:bg-accent-hover"
                  href="/scan"
                >
                  {t('scanLabels')}
                </Link>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="text-title font-semibold">{t('outcomeHeading')}</h2>
              <p className="text-dense text-ink-muted">{t('outcomeHelp')}</p>
              <OutcomeForm runId={run.id} current={run.proposed_outcome} />
            </section>
          </>
        )}
      </div>
    </>
  );
}
