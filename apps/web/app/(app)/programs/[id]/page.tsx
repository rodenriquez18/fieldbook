import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { BuildRelease, SimulateDays } from './controls';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, TextInput } from '@/components/design/inputs';
import {
  setEquipmentCheckRequired,
  setLocationRequirement,
  setSupervisorReview,
} from '@/lib/design/actions';
import { setRetainedSampleRate } from '@/lib/checklist/actions';
import { requireActiveUser } from '@/lib/auth/session';
import { OUTCOME_TONE, QUALITY_TONE } from '@/lib/status';
import { createClient } from '@/lib/supabase/server';
import { sortFrom, sortRows } from '@/lib/sorting';
import { SortHeader } from '@/components/shell/sort-header';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

/** A program for Datafield staff: design, locked prediction, runs, simulated money and releases. */
const RUN_SORT = ['run', 'condition', 'manufacturer', 'stage', 'quality', 'outcome'] as const;

export default async function ProgramPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sort?: string | string[] }>;
}) {
  const { id } = await params;
  const sort = sortFrom((await searchParams).sort, RUN_SORT, { key: 'run', desc: false });
  const user = await requireActiveUser();
  const designer = canDesign(datafieldRoles(user));
  const t = await getTranslations('Work.program');
  const c = await getTranslations('Checklist');
  const m = await getTranslations('Manufacturers');
  const p = await getTranslations('Work.progress');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select(
      'id, code, name, program_type, retained_sample_every, require_location, supervisor_review, equipment_check_required',
    )
    .eq('id', id)
    .maybeSingle();
  if (!program) notFound();
  const synthetic = program.program_type === 'synthetic';

  const [
    { data: confidential },
    { data: protocol },
    { data: predictions },
    { data: runs },
    { data: ledger },
    { data: releases },
  ] = await Promise.all([
    supabase
      .from('program_confidential')
      .select('research_question, hypothesis')
      .eq('program_id', id)
      .maybeSingle(),
    supabase
      .from('protocol_versions')
      .select(
        'id, version, status, acceptance_criteria, safety_stop, variables ( key, name, role, unit, levels, target, tolerance, sort_order ), design_conditions ( code, label, is_control, replicates ), observation_templates ( day_offset, window_days, late_limit_days )',
      )
      .eq('program_id', id)
      .eq('status', 'published')
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('model_predictions')
      .select('id, provider, model_id, response, locked_at, sha256')
      .eq('program_id', id)
      .order('created_at'),
    supabase
      .from('runs')
      .select(
        'id, code, stage, quality_status, outcome, expert_status, design_conditions ( code ), assignments ( organizations ( code ) )',
      )
      .eq('program_id', id)
      .order('run_number'),
    supabase
      .from('simulation_ledger_entries')
      .select('id, kind, amount_minor, currency, created_at, runs ( code )')
      .eq('program_id', id)
      .order('created_at'),
    supabase
      .from('dataset_releases')
      .select('id, version, status, release_kind, built_at')
      .eq('program_id', id)
      .order('created_at', { ascending: false }),
  ]);
  const nextVersion = `1.${(releases ?? []).length}`;

  const sortedRuns = sortRows(runs ?? [], sort, (r, k) => {
    switch (k) {
      case 'run':
        return r.code;
      case 'condition':
        return r.design_conditions?.code;
      case 'manufacturer':
        return r.assignments?.organizations?.code;
      case 'stage':
        return t(`stages.${r.stage}`);
      case 'quality':
        return s(`quality.${r.quality_status}`);
      case 'outcome':
        return r.outcome ? s(`outcome.${r.outcome}`) : null;
    }
  });
  return (
    <>
      <PageHeader
        title={`${program.code} · ${program.name}`}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <nav aria-label={p('sections')} className="flex flex-wrap gap-x-6">
          <Link
            prefetch={false}
            href={`/programs/${id}/manufacturers`}
            className="text-dense text-accent underline"
          >
            {m('link')}
          </Link>
          <Link
            prefetch={false}
            href={`/programs/${id}/dataset`}
            className="text-dense text-accent underline"
          >
            {p('datasetStudio')}
          </Link>
          <Link
            prefetch={false}
            href={`/storage/${id}`}
            className="text-dense text-accent underline"
          >
            {p('storage')}
          </Link>
          <Link
            prefetch={false}
            href={`/programs/${id}/progress`}
            className="text-dense text-accent underline"
          >
            {p('link')}
          </Link>
        </nav>
        {synthetic && (
          <p className="rounded-md border border-synthetic bg-synthetic-tint p-3 text-dense text-synthetic">
            {t('syntheticNotice')}
          </p>
        )}

        {/* Retained-sample re-testing (spec: Detection and audit controls): off unless set. */}
        <section aria-labelledby="retained" className="flex flex-col gap-2">
          <h2 id="retained" className="text-title font-semibold">
            {c('retainedTitle')}
          </h2>
          <p className="text-body" data-testid="retained-share">
            {program.retained_sample_every
              ? c('retainedEvery', { every: program.retained_sample_every })
              : c('retainedOff')}
          </p>
          <p className="text-dense text-ink-muted">{c('retainedHelp')}</p>
          {designer && (
            <ActionForm action={setRetainedSampleRate} submitLabel={c('retainedSave')}>
              <Hidden values={{ programId: program.id }} />
              <TextInput
                label={c('retainedLabel')}
                help={c('retainedLabelHelp')}
                name="every"
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                defaultValue={program.retained_sample_every ?? ''}
              />
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="photo-location" className="flex flex-col gap-2">
          <h2 id="photo-location" className="text-title font-semibold">
            {t('location.title')}
          </h2>
          <p className="text-dense text-ink-muted">{t('location.help')}</p>
          <p className="text-body" data-testid="location-state">
            {program.require_location ? t('location.on') : t('location.off')}
          </p>
          {designer && (
            <ActionForm action={setLocationRequirement} submitLabel={t('location.save')}>
              <Hidden values={{ programId: program.id }} />
              <Check
                label={t('location.require')}
                name="required"
                value="true"
                defaultChecked={program.require_location}
              />
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="supervisor-step" className="flex flex-col gap-2">
          <h2 id="supervisor-step" className="text-title font-semibold">
            {t('supervisor.title')}
          </h2>
          <p className="text-dense text-ink-muted">{t('supervisor.help')}</p>
          <p className="text-body" data-testid="supervisor-state">
            {program.supervisor_review ? t('supervisor.on') : t('supervisor.off')}
          </p>
          {designer && (
            <ActionForm action={setSupervisorReview} submitLabel={t('supervisor.save')}>
              <Hidden values={{ programId: program.id }} />
              <Check
                label={t('supervisor.require')}
                name="on"
                value="true"
                defaultChecked={program.supervisor_review}
              />
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="equipment-check" className="flex flex-col gap-2">
          <h2 id="equipment-check" className="text-title font-semibold">
            {t('equipmentCheck.title')}
          </h2>
          <p className="text-dense text-ink-muted">{t('equipmentCheck.help')}</p>
          <p className="text-body" data-testid="equipment-check-state">
            {program.equipment_check_required ? t('equipmentCheck.on') : t('equipmentCheck.off')}
          </p>
          {designer && (
            <ActionForm action={setEquipmentCheckRequired} submitLabel={t('equipmentCheck.save')}>
              <Hidden values={{ programId: program.id }} />
              <Check
                label={t('equipmentCheck.require')}
                name="on"
                value="true"
                defaultChecked={program.equipment_check_required}
              />
            </ActionForm>
          )}
        </section>

        {confidential && (
          <section className="flex flex-col gap-2">
            <h2 className="text-title font-semibold">{t('objective')}</h2>
            <p className="text-dense text-ink-muted">{t('confidentialNote')}</p>
            <p className="text-body">{confidential.research_question}</p>
            {confidential.hypothesis && (
              <p className="text-body text-ink-muted">
                {t('hypothesis', { text: confidential.hypothesis })}
              </p>
            )}
          </section>
        )}

        {protocol && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">
              {t('protocol', { version: protocol.version })}
            </h2>
            <div className="overflow-x-auto rounded-md border border-rule bg-surface">
              <table className="w-full text-left text-dense">
                <thead className="border-b border-rule text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('variable')}</th>
                    <th className="px-3 py-2 font-medium">{t('role')}</th>
                    <th className="px-3 py-2 font-medium">{t('targetLevels')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {[...protocol.variables]
                    .sort((a, b) => a.sort_order - b.sort_order)
                    .map((v) => (
                      <tr key={v.key}>
                        <td className="px-3 py-2">{v.name}</td>
                        <td className="px-3 py-2">{t(`roles.${v.role}`)}</td>
                        <td className="px-3 py-2 font-mono">
                          {v.levels?.length ? v.levels.join(', ') : (v.target ?? '')} {v.unit ?? ''}
                          {v.tolerance !== null ? ` ± ${v.tolerance}` : ''}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <p className="text-dense text-ink-muted">
              {t('conditions', {
                list: [...protocol.design_conditions]
                  .sort((a, b) => a.code.localeCompare(b.code))
                  .map((c) => `${c.code} (${c.label}) × ${c.replicates}`)
                  .join('; '),
              })}
            </p>
            <p className="text-dense text-ink-muted">
              {t('schedule', {
                days: [...protocol.observation_templates]
                  .sort((a, b) => a.day_offset - b.day_offset)
                  .map((o) => o.day_offset)
                  .join(', '),
              })}
            </p>
            <p className="text-dense text-ink-muted">
              {t('acceptance', { text: protocol.acceptance_criteria })}
            </p>
            <p className="text-dense text-ink-muted">
              {t('safety', { text: protocol.safety_stop })}
            </p>
          </section>
        )}

        {(predictions ?? []).length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-title font-semibold">{t('predictions')}</h2>
            {(predictions ?? []).map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-3 text-dense"
              >
                <span>
                  {p.provider} / {p.model_id}: {p.response}
                </span>
                <span className="text-ink-muted">
                  {p.locked_at
                    ? t('locked', {
                        time: format.dateTime(new Date(p.locked_at), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }),
                        sha: p.sha256?.slice(0, 12) ?? '',
                      })
                    : t('unlocked')}
                </span>
              </div>
            ))}
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t('runs')}</h2>
          {/* Phones and tablets: record rows. */}
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface lg:hidden">
            {sortedRuns.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span className="text-body">
                  <Link
                    prefetch={false}
                    className="font-mono text-accent underline"
                    href={`/review/${r.id}`}
                  >
                    {r.code}
                  </Link>{' '}
                  · {r.design_conditions?.code} ·{' '}
                  {r.assignments?.organizations?.code ?? t('unallocated')} ·{' '}
                  {t(`stages.${r.stage}`)}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={QUALITY_TONE[r.quality_status]}>
                    {s(`quality.${r.quality_status}`)}
                  </Badge>
                  {r.outcome && (
                    <Badge tone={OUTCOME_TONE[r.outcome]}>{s(`outcome.${r.outcome}`)}</Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {/* Desktop: a full table, sortable from the header. */}
          <div className="hidden max-h-[70vh] overflow-auto rounded-md border border-rule bg-surface lg:block">
            <table aria-label={t('runs')} className="w-full text-left text-dense">
              <thead className="sticky top-0 border-b border-rule-strong bg-surface-sunken">
                <tr>
                  {RUN_SORT.map((k) => (
                    <SortHeader
                      key={k}
                      label={t(`runColumns.${k}`)}
                      column={k}
                      sort={sort}
                      path={`/programs/${id}`}
                    />
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {sortedRuns.map((r) => (
                  <tr key={r.id} className="h-10 hover:bg-accent-tint/40">
                    <td className="px-3 py-1">
                      <Link
                        prefetch={false}
                        className="font-mono text-accent underline"
                        href={`/review/${r.id}`}
                      >
                        {r.code}
                      </Link>
                    </td>
                    <td className="px-3 py-1 font-mono">{r.design_conditions?.code}</td>
                    <td className="px-3 py-1 font-mono">
                      {r.assignments?.organizations?.code ?? t('unallocated')}
                    </td>
                    <td className="px-3 py-1">{t(`stages.${r.stage}`)}</td>
                    <td className="px-3 py-1">
                      <Badge tone={QUALITY_TONE[r.quality_status]}>
                        {s(`quality.${r.quality_status}`)}
                      </Badge>
                    </td>
                    <td className="px-3 py-1">
                      {r.outcome && (
                        <Badge tone={OUTCOME_TONE[r.outcome]}>{s(`outcome.${r.outcome}`)}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {synthetic && designer && sortedRuns.some((r) => r.stage === 'produced') && (
            <ul className="flex flex-col gap-2">
              {sortedRuns
                .filter((r) => r.stage === 'produced')
                .map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 text-dense">
                    <span className="font-mono">{r.code}</span>
                    <SimulateDays runId={r.id} />
                  </li>
                ))}
            </ul>
          )}
        </section>

        {synthetic && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('simulationLedger')}</h2>
            <p className="text-dense text-ink-muted">{t('simulationHelp')}</p>
            {(ledger ?? []).length === 0 ? (
              <p className="text-body text-ink-muted">{t('noEntries')}</p>
            ) : (
              <ul className="divide-y divide-rule rounded-md border border-synthetic bg-surface">
                {(ledger ?? []).map((e) => (
                  <li
                    key={e.id}
                    className="flex items-center justify-between gap-2 px-4 py-3 text-body"
                  >
                    <span>
                      {t(`ledger.${e.kind}`)} {e.runs?.code ? `· ${e.runs.code}` : ''}
                    </span>
                    <span className="flex items-center gap-2 font-mono tabular-nums">
                      {format.number(e.amount_minor / 100, {
                        style: 'currency',
                        currency: e.currency,
                      })}
                      <SyntheticMarker label={t('simulated')} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t('releases')}</h2>
          {(releases ?? []).length > 0 && (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(releases ?? []).map((r) => (
                <li key={r.id}>
                  <Link
                    prefetch={false}
                    href={`/releases/${r.id}`}
                    className="flex min-h-12 items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                  >
                    <span className="text-body">{t('release', { version: r.version })}</span>
                    <Badge tone={r.status === 'built' || r.status === 'released' ? 'ok' : 'info'}>
                      {t(`releaseStatus.${r.status}`)}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {designer && <BuildRelease programId={program.id} version={nextVersion} />}
        </section>
      </div>
    </>
  );
}
