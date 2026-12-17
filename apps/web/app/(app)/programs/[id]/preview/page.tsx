import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ProductionForm } from '../../../runs/[id]/production-form';
import { RunSteps } from '../../../runs/[id]/run-steps';
import { ObservationForm } from '../../../samples/[id]/observation-form';
import { requireActiveUser } from '@/lib/auth/session';
import { loadIngredients } from '@/lib/work/batch';
import { createClient } from '@/lib/supabase/server';
import { GuidelineFiles } from '@/components/work/guideline-files';
import { FORM_VARIABLE_COLUMNS, toFormVariable } from '@/lib/work/form-variables';

/**
 * Preview (spec: Templates > the preview shows exactly what an operator will see on a phone):
 * the real operator forms, at phone width, for the latest version and its first condition.
 * Nothing can be submitted from here.
 */
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Design');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select('id, code, name, program_type')
    .eq('id', id)
    .maybeSingle();
  if (!program) notFound();
  const { data: version } = await supabase
    .from('protocol_versions')
    .select('id, version, photo_protocol')
    .eq('program_id', id)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!version) notFound();
  const [{ data: vars }, { data: conds }, { data: tmpls }, { data: guides }, { data: guideFiles }] =
    await Promise.all([
      supabase
        .from('variables')
        .select(FORM_VARIABLE_COLUMNS)
        .eq('protocol_version_id', version.id)
        .order('sort_order'),
      supabase
        .from('design_conditions')
        .select('code, label, targets, formula')
        .eq('protocol_version_id', version.id)
        .order('code')
        .limit(1),
      supabase
        .from('observation_templates')
        .select(
          'id, day_offset, variable_keys, photo_required, video_required, label_in_photo, sample_groups ( name )',
        )
        .eq('protocol_version_id', version.id)
        .order('day_offset'),
      supabase
        .from('guidelines')
        .select('kind, body')
        .eq('protocol_version_id', version.id)
        .order('kind'),
      supabase
        .from('guideline_files')
        .select('id, kind, caption, file_name, received_at')
        .eq('protocol_version_id', version.id)
        .order('kind')
        .order('sort_order'),
    ]);
  const condition = conds?.[0];
  const [ingredients, { data: steps }] = await Promise.all([
    loadIngredients(supabase, version.id, condition?.formula),
    supabase
      .from('process_steps')
      .select(
        'id, step_number, title, instruction, timed, planned_seconds, variable_keys, photo_required, video_required',
      )
      .eq('protocol_version_id', version.id)
      .order('step_number'),
  ]);
  const targets = (condition?.targets ?? {}) as Record<string, unknown>;
  const productionAll = (vars ?? [])
    .filter((v) => v.stage !== 'observation')
    .map((v) => toFormVariable(v, targets));
  // Fields recorded at a step are asked there, not in the production log (ADR 0009).
  const stepKeys = new Set((steps ?? []).flatMap((x) => x.variable_keys));
  const production = productionAll.filter((v) => !stepKeys.has(v.key));
  return (
    <>
      <PageHeader
        title={t('previewTitle', { code: program.code, version: version.version })}
        actions={
          program.program_type === 'synthetic' ? (
            <SyntheticMarker label={s('synthetic')} />
          ) : undefined
        }
      />
      <div className="flex flex-wrap gap-8 px-4 py-6 md:px-8">
        <section
          aria-label={t('previewProduction')}
          className="flex w-[390px] max-w-full flex-col gap-3 rounded-lg border-4 border-ink p-4"
        >
          <h2 className="text-title font-semibold">{t('previewProduction')}</h2>
          {condition && (
            <p className="text-dense text-ink-muted">
              {t('previewCondition', { code: condition.code, label: condition.label })}
            </p>
          )}
          {((guides ?? []).length > 0 || (guideFiles ?? []).length > 0) && (
            <details className="rounded-sm border border-rule p-2 text-dense">
              <summary>{t('guidelines')}</summary>
              {(guides ?? []).map((g) => (
                <p key={`${g.kind}:${g.body}`} className="mt-2 whitespace-pre-line">
                  <strong>{t(`guidelineKinds.${g.kind}`)}:</strong> {g.body}
                </p>
              ))}
              <div className="mt-2">
                <GuidelineFiles files={guideFiles ?? []} />
              </div>
            </details>
          )}
          {(steps ?? []).length > 0 && (
            <RunSteps
              runId={program.id}
              steps={steps ?? []}
              records={[]}
              variables={productionAll}
              preview
            />
          )}
          <ProductionForm
            runId={program.id}
            variables={production}
            ingredients={ingredients}
            preview
          />
        </section>
        {(tmpls ?? []).map((o) => (
          <section
            key={o.id}
            aria-label={
              o.sample_groups
                ? `${t('day', { day: o.day_offset })} · ${o.sample_groups.name}`
                : t('day', { day: o.day_offset })
            }
            className="flex w-[390px] max-w-full flex-col gap-3 rounded-lg border-4 border-ink p-4"
          >
            <h2 className="text-title font-semibold">
              {t('previewObservation', { day: o.day_offset })}
            </h2>
            {o.sample_groups && <p className="text-dense text-ink-muted">{o.sample_groups.name}</p>}
            <ObservationForm
              userId={`preview-${user.id}`}
              observationId={`preview-${o.id}`}
              runId={program.id}
              sampleId={program.id}
              scanMethod="camera"
              variables={(vars ?? [])
                .filter((v) => o.variable_keys.includes(v.key))
                .map((v) => toFormVariable(v))}
              photoRequired={o.photo_required}
              videoRequired={o.video_required}
              labelRequired={o.label_in_photo}
              photoProtocol={version.photo_protocol}
              preview
            />
          </section>
        ))}
      </div>
    </>
  );
}
