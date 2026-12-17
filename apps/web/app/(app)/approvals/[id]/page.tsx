import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextArea } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { approveVersion } from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';

/**
 * An expert reviews one exact protocol version: objective, design, schedule, acceptance and safety,
 * and every warning the designer acknowledged with their reason; then approves it with the scope
 * and any limitations (QA-031).
 */
export default async function ApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Approvals');
  const d = await getTranslations('Design');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: v } = await supabase
    .from('protocol_versions')
    .select(
      'id, version, status, program_id, acceptance_criteria, safety_stop, created_by, programs ( code, name, program_type )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!v) notFound();
  const [conf, vars, conds, allocs, tmpls, warnings, approvals, profile] = await Promise.all([
    supabase
      .from('program_confidential')
      .select('research_question, hypothesis')
      .eq('program_id', v.program_id)
      .maybeSingle(),
    supabase
      .from('variables')
      .select('id, key, name, role, unit, levels, target, tolerance, method')
      .eq('protocol_version_id', id)
      .order('sort_order'),
    supabase
      .from('design_conditions')
      .select('id, code, label, replicates, is_control')
      .eq('protocol_version_id', id)
      .order('code'),
    supabase
      .from('design_allocations')
      .select('design_condition_id, runs, organizations ( code )')
      .eq('protocol_version_id', id),
    supabase
      .from('observation_templates')
      .select('day_offset, window_days, late_limit_days, variable_keys, sample_groups ( name )')
      .eq('protocol_version_id', id)
      .order('day_offset'),
    supabase.rpc('design_warnings', { p_version: id }),
    supabase
      .from('expert_approvals')
      .select('id, expert_id, scope, limitations, approved_at')
      .eq('protocol_version_id', id),
    supabase.from('expert_profiles').select('qualifications').eq('user_id', user.id).maybeSingle(),
  ]);
  const mine = (approvals.data ?? []).find((a) => a.expert_id === user.id);
  return (
    <>
      <PageHeader title={t('reviewTitle', { code: v.programs?.code ?? '', version: v.version })} />
      <div className="flex max-w-[1100px] flex-col gap-8 px-4 py-6 md:px-8">
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{d('steps.objective')}</h2>
          <p className="text-body">{conf.data?.research_question}</p>
          {conf.data?.hypothesis && (
            <p className="text-body text-ink-muted">{conf.data.hypothesis}</p>
          )}
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{d('steps.variables')}</h2>
          <ul className="flex flex-col gap-1 text-body">
            {(vars.data ?? []).map((x) => (
              <li key={x.id}>
                {x.name} · {d(`roles.${x.role}`)} ·{' '}
                <span className="font-mono">
                  {x.levels?.length ? x.levels.join(', ') : (x.target ?? '')} {x.unit ?? ''}
                  {x.tolerance !== null ? ` ± ${x.tolerance}` : ''}
                </span>
                {x.method ? ` · ${x.method}` : ''}
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{d('steps.design')}</h2>
          <ul className="flex flex-col gap-1 text-body">
            {(conds.data ?? []).map((c) => (
              <li key={c.id}>
                <span className="font-mono">{c.code}</span> · {c.label} ·{' '}
                {d('replicatesN', { n: c.replicates })}
                {' · '}
                {(allocs.data ?? [])
                  .filter((a) => a.design_condition_id === c.id)
                  .map((a) => `${a.organizations?.code ?? ''} × ${a.runs}`)
                  .join(', ') || d('unallocated')}
              </li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{d('steps.schedule')}</h2>
          <p className="text-body">
            {(tmpls.data ?? [])
              .map(
                (o) =>
                  `${o.sample_groups ? `${o.sample_groups.name}: ` : ''}${d('day', { day: o.day_offset })} (${o.variable_keys.join(', ')})`,
              )
              .join(' · ')}
          </p>
          <p className="text-body">
            <strong>{d('acceptanceCriteria')}:</strong> {v.acceptance_criteria}
          </p>
          <p className="text-body">
            <strong>{d('safetyStop')}:</strong> {v.safety_stop}
          </p>
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-title font-semibold">{t('warnings')}</h2>
          {(warnings.data ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{d('noWarnings')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {(warnings.data ?? []).map((w) => (
                <li
                  key={`${w.kind}:${w.detail}`}
                  className="rounded-md border border-warn bg-warn-tint p-3 text-body"
                >
                  <strong>{d(`warningKinds.${w.kind}`)}</strong> · {w.detail}
                  <br />
                  {w.acknowledged
                    ? d('acknowledged', { reason: w.reason ?? '' })
                    : t('notAcknowledged')}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t('approve')}</h2>
          {mine ? (
            <Badge tone="ok">
              {t('youApproved', {
                time: format.dateTime(new Date(mine.approved_at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </Badge>
          ) : v.status !== 'draft' ? (
            <p className="text-body text-ink-muted">{t('notDraft')}</p>
          ) : !profile.data ? (
            <p className="text-body text-warn">{t('noProfile')}</p>
          ) : (
            <ActionForm
              action={approveVersion}
              submitLabel={t('approveButton', { version: v.version })}
              variant="primary"
            >
              <Hidden values={{ versionId: v.id }} />
              <p className="text-dense text-ink-muted">
                {t('asRecorded', { qualifications: profile.data.qualifications })}
              </p>
              <TextArea label={t('scope')} name="scope" required help={t('scopeHelp')} />
              <TextArea label={t('limitations')} name="limitations" help={t('limitationsHelp')} />
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}
