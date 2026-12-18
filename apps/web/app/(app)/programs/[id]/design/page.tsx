import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { ActionForm } from '@/components/design/action-form';
import { BatchSheetDesigner } from '@/components/design/batch-sheet-designer';
import { Check, Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import {
  acknowledgeWarning,
  deleteGuideline,
  removeGuidelineFile,
  deleteObservationTemplate,
  deleteSampleGroup,
  deleteVariable,
  balanceAllocation,
  deleteCondition,
  generateDesign,
  lockPrediction,
  newVersion,
  publishVersion,
  saveAllocation,
  saveAsTemplate,
  saveCondition,
  setRunOrder,
  saveGuideline,
  saveObjective,
  saveObservationTemplate,
  savePrediction,
  saveProtocolText,
  saveSampleGroup,
  saveVariable,
} from '@/lib/design/actions';
import { respondFieldRequest } from '@/lib/manufacturers/actions';
import { GuidelineFiles } from '@/components/work/guideline-files';
import { GuidelineFileUpload } from '@/components/work/guideline-file-upload';
import { createClient } from '@/lib/supabase/server';
import { wholeMonths } from '@/lib/design/schedule';
import { ParameterPicker, fromCatalog } from '@/components/design/parameter-picker';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

const ROLES = ['independent', 'controlled', 'dependent', 'observed', 'judgment'] as const;
const TYPES = [
  'number',
  'integer',
  'boolean',
  'single_choice',
  'multiple_choice',
  'text',
  'datetime',
  'table',
  'photo',
  'video',
  'instrument_file',
] as const;
const STAGES = ['setup', 'production', 'observation'] as const;
const GUIDELINE_KINDS = [
  'procedure',
  'safety',
  'photography',
  'labelling',
  'storage',
  'problems',
] as const;

type Variable = {
  id: string;
  key: string;
  name: string;
  role: string;
  data_type: string;
  unit: string | null;
  alternative_units: string[];
  stage: string;
  target: number | null;
  tolerance: number | null;
  levels: number[] | null;
  choices: string[] | null;
  expected_min: number | null;
  expected_max: number | null;
  hard_min: number | null;
  hard_max: number | null;
  method: string;
  sort_order: number;
  config: unknown;
};

/** The experiment designer (spec: Experiment designer, steps 1-8). */
export default async function DesignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ param?: string }>;
}) {
  const { id } = await params;
  const { param } = await searchParams;
  const user = await requireActiveUser();
  const designer = canDesign(datafieldRoles(user));
  const t = await getTranslations('Design');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select('id, code, name, program_type')
    .eq('id', id)
    .maybeSingle();
  if (!program) notFound();
  const { data: versions } = await supabase
    .from('protocol_versions')
    .select(
      'id, version, status, published_at, acceptance_criteria, safety_stop, photo_protocol, randomise_run_order',
    )
    .eq('program_id', id)
    .order('version', { ascending: false });
  const current = versions?.[0];
  if (!current) notFound();
  const v = current.id;
  const editable = designer && current.status === 'draft';

  const [
    conf,
    vars,
    conds,
    allocs,
    groups,
    tmpls,
    guides,
    preds,
    warnings,
    approvals,
    orgs,
    units,
    templates,
    fieldRequests,
    guideFiles,
  ] = await Promise.all([
    supabase.from('program_confidential').select('*').eq('program_id', id).maybeSingle(),
    supabase
      .from('variables')
      .select('*')
      .eq('protocol_version_id', v)
      .order('sort_order')
      .order('key'),
    supabase.from('design_conditions').select('*').eq('protocol_version_id', v).order('code'),
    supabase.from('design_allocations').select('*').eq('protocol_version_id', v),
    supabase.from('sample_groups').select('*').eq('protocol_version_id', v).order('name'),
    supabase
      .from('observation_templates')
      .select('*')
      .eq('protocol_version_id', v)
      .order('day_offset'),
    supabase
      .from('guidelines')
      .select('*')
      .eq('protocol_version_id', v)
      .order('kind')
      .order('sort_order'),
    supabase.from('model_predictions').select('*').eq('program_id', id).order('created_at'),
    supabase.rpc('design_warnings', { p_version: v }),
    supabase
      .from('expert_approvals')
      .select(
        'id, protocol_version_id, scope, limitations, qualifications, approved_at, profiles ( email, full_name )',
      )
      .order('approved_at'),
    supabase
      .from('organizations')
      .select('id, code, name')
      .eq('kind', 'manufacturer')
      .order('code'),
    supabase.from('units').select('code, dimension').order('dimension').order('sort_order'),
    supabase.from('program_templates').select('id, name').order('created_at', { ascending: false }),
    supabase
      .from('field_requests')
      .select('id, field_name, reason, status, response, created_at, organizations ( code )')
      .eq('program_id', id)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('guideline_files')
      .select('id, kind, caption, file_name, received_at')
      .eq('protocol_version_id', v)
      .order('kind')
      .order('sort_order'),
  ]);
  const variables = (vars.data ?? []) as Variable[];
  const conditions = conds.data ?? [];
  const versionIds = new Set((versions ?? []).map((x) => x.id));
  const programApprovals = (approvals.data ?? []).filter((a) =>
    versionIds.has(a.protocol_version_id),
  );
  const hidden = { programId: id, versionId: v };
  const unitOptions = [
    { value: '', label: '—' },
    ...(units.data ?? []).map((u) => ({ value: u.code, label: `${u.code} (${u.dimension})` })),
  ];
  const dependentKeys = variables.filter(
    (x) =>
      x.stage === 'observation' && !['photo', 'video', 'instrument_file'].includes(x.data_type),
  );
  const openWarnings = (warnings.data ?? []).filter((w) => !w.acknowledged).length;
  // A parameter picked from the shared list fills the "Add a field" form (ADR 0009).
  const picked =
    param && /^[0-9a-f-]{36}$/.test(param)
      ? ((
          await supabase
            .from('parameter_catalog')
            .select(
              'id, name, suggested_key, tool, entered_by, unit_text, frequency, route, suggested_unit, suggested_type, suggested_stage, suggested_role',
            )
            .eq('id', param)
            .maybeSingle()
        ).data ?? null)
      : null;

  const variableFields = (x?: Variable) => {
    const cfg = (x?.config ?? {}) as {
      help?: string;
      example?: string;
      required?: boolean;
      show_if?: { key: string; equals: unknown };
      columns?: { key: string; label: string; type: string; required: boolean }[];
      total?: { column: string; equals: number; tolerance: number };
    };
    return (
      <div className="grid gap-3 md:grid-cols-3">
        <Hidden values={{ ...hidden, id: x?.id ?? '' }} />
        <TextInput
          label={t('var.key')}
          name="key"
          defaultValue={x?.key}
          required
          help={t('var.keyHelp')}
        />
        <TextInput label={t('var.name')} name="name" defaultValue={x?.name} required />
        <TextInput
          label={t('var.order')}
          name="sort_order"
          inputMode="numeric"
          defaultValue={x?.sort_order ?? (variables.length + 1) * 10}
        />
        <Select
          label={t('var.role')}
          name="role"
          defaultValue={x?.role ?? 'dependent'}
          options={ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) }))}
        />
        <Select
          label={t('var.type')}
          name="data_type"
          defaultValue={x?.data_type ?? 'number'}
          options={TYPES.map((r) => ({ value: r, label: t(`types.${r}`) }))}
        />
        <Select
          label={t('var.stage')}
          name="stage"
          defaultValue={x?.stage ?? 'observation'}
          options={STAGES.map((r) => ({ value: r, label: t(`stages.${r}`) }))}
        />
        <Select
          label={t('var.unit')}
          name="unit"
          defaultValue={x?.unit ?? ''}
          options={unitOptions}
          help={t('var.unitHelp')}
        />
        <Select
          label={t('var.alternatives')}
          name="alternative_units"
          multiple
          defaultValue={x?.alternative_units ?? []}
          options={(units.data ?? []).map((u) => ({ value: u.code, label: u.code }))}
        />
        <TextInput label={t('var.method')} name="method" defaultValue={x?.method} />
        <TextInput
          label={t('var.levels')}
          name="levels"
          defaultValue={x?.levels?.join(', ') ?? ''}
          help={t('var.levelsHelp')}
        />
        <TextInput
          label={t('var.target')}
          name="target"
          inputMode="decimal"
          defaultValue={x?.target ?? ''}
        />
        <TextInput
          label={t('var.tolerance')}
          name="tolerance"
          inputMode="decimal"
          defaultValue={x?.tolerance ?? ''}
        />
        <TextInput
          label={t('var.expectedMin')}
          name="expected_min"
          inputMode="decimal"
          defaultValue={x?.expected_min ?? ''}
        />
        <TextInput
          label={t('var.expectedMax')}
          name="expected_max"
          inputMode="decimal"
          defaultValue={x?.expected_max ?? ''}
        />
        <TextInput
          label={t('var.hardMin')}
          name="hard_min"
          inputMode="decimal"
          defaultValue={x?.hard_min ?? ''}
          help={t('var.hardHelp')}
        />
        <TextInput
          label={t('var.hardMax')}
          name="hard_max"
          inputMode="decimal"
          defaultValue={x?.hard_max ?? ''}
        />
        <TextArea
          label={t('var.choices')}
          name="choices"
          defaultValue={x?.choices?.join('\n') ?? ''}
          help={t('var.choicesHelp')}
        />
        <TextArea
          label={t('var.columns')}
          name="columns"
          defaultValue={
            cfg.columns
              ?.map((c) => `${c.key} | ${c.label} | ${c.type}${c.required ? '' : ' | optional'}`)
              .join('\n') ?? ''
          }
          help={t('var.columnsHelp')}
        />
        <div className="grid gap-2">
          <TextInput
            label={t('var.totalColumn')}
            name="total_column"
            defaultValue={cfg.total?.column ?? ''}
            help={t('var.totalHelp')}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextInput
              label={t('var.totalEquals')}
              name="total_equals"
              defaultValue={cfg.total?.equals ?? ''}
            />
            <TextInput
              label={t('var.totalTolerance')}
              name="total_tolerance"
              defaultValue={cfg.total?.tolerance ?? ''}
            />
          </div>
        </div>
        <TextInput label={t('var.help')} name="help" defaultValue={cfg.help ?? ''} />
        <TextInput label={t('var.example')} name="example" defaultValue={cfg.example ?? ''} />
        <div className="grid grid-cols-2 gap-2">
          <TextInput
            label={t('var.showIfKey')}
            name="show_if_key"
            defaultValue={cfg.show_if?.key ?? ''}
            help={t('var.showIfHelp')}
          />
          <TextInput
            label={t('var.showIfEquals')}
            name="show_if_equals"
            defaultValue={cfg.show_if ? String(cfg.show_if.equals) : ''}
          />
        </div>
        <Check label={t('var.optional')} name="optional" defaultChecked={cfg.required === false} />
      </div>
    );
  };

  const step = (n: number, key: string) => (
    <h2 id={key} className="scroll-mt-4 text-title font-semibold">
      {t('step', { n })} · {t(`steps.${key}`)}
    </h2>
  );

  return (
    <>
      <PageHeader
        title={t('title', { code: program.code, name: program.name })}
        actions={
          program.program_type === 'synthetic' ? (
            <SyntheticMarker label={s('synthetic')} />
          ) : (
            <Badge tone="neutral">{t(`programTypes.${program.program_type}`)}</Badge>
          )
        }
      />
      <div className="flex max-w-[1200px] flex-col gap-10 px-4 py-6 md:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={current.status === 'published' ? 'ok' : 'info'}>
            {t('versionStatus', {
              version: current.version,
              status: t(`protocolStatus.${current.status}`),
            })}
          </Badge>
          <Link
            prefetch={false}
            className="text-dense text-accent underline"
            href={`/programs/${id}/preview`}
          >
            {t('preview')}
          </Link>
          <Link
            prefetch={false}
            className="text-dense text-accent underline"
            href={`/programs/${id}`}
          >
            {t('runsAndReleases')}
          </Link>
          {(versions ?? []).length > 1 && (
            <span className="text-dense text-ink-muted">
              {t('history', {
                list: (versions ?? [])
                  .map((x) => `v${x.version} ${t(`protocolStatus.${x.status}`)}`)
                  .join(' · '),
              })}
            </span>
          )}
        </div>
        {current.status === 'published' && (
          <section className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4">
            <p className="text-body">{t('lockedNotice', { version: current.version })}</p>
            {designer && (
              <ActionForm
                action={newVersion}
                submitLabel={t('newVersion', { version: current.version + 1 })}
                variant="primary"
              >
                <Hidden values={{ programId: id }} />
              </ActionForm>
            )}
          </section>
        )}

        {(fieldRequests.data ?? []).length > 0 && (
          <section aria-labelledby="field-requests" className="flex flex-col gap-3">
            <h2 id="field-requests" className="text-title font-semibold">
              {t('fieldRequests.title')}
            </h2>
            <p className="text-dense text-ink-muted">{t('fieldRequests.intro')}</p>
            <ul className="flex flex-col gap-2">
              {(fieldRequests.data ?? []).map((r) => (
                <li
                  key={r.id}
                  className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body font-medium">
                      {r.field_name}{' '}
                      <span className="font-mono text-dense text-ink-muted">
                        {r.organizations?.code}
                      </span>
                    </span>
                    <Badge
                      tone={
                        r.status === 'open' ? 'warn' : r.status === 'accepted' ? 'ok' : 'neutral'
                      }
                    >
                      {t(`fieldRequests.status.${r.status}`)}
                    </Badge>
                  </div>
                  <p className="text-dense text-ink-muted">
                    {format.dateTime(new Date(r.created_at), { dateStyle: 'medium' })} · {r.reason}
                  </p>
                  {r.response && <p className="text-dense">{r.response}</p>}
                  {designer && r.status === 'open' && (
                    <ActionForm
                      action={respondFieldRequest}
                      submitLabel={t('fieldRequests.answer')}
                    >
                      <Hidden values={{ programId: id, requestId: r.id }} />
                      <Select
                        label={t('fieldRequests.decision')}
                        name="decision"
                        options={[
                          { value: 'accept', label: t('fieldRequests.accept') },
                          { value: 'decline', label: t('fieldRequests.decline') },
                        ]}
                      />
                      <TextInput
                        label={t('fieldRequests.response')}
                        name="response"
                        maxLength={2000}
                      />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <nav aria-label={t('stepsNav')} className="flex flex-wrap gap-x-4 gap-y-1 text-dense">
          {[
            'objective',
            'prediction',
            'variables',
            'design',
            'sampling',
            'schedule',
            'acceptance',
            'review',
          ].map((k, i) => (
            <a key={k} href={`#${k}`} className="text-accent underline">
              {i + 1}. {t(`steps.${k}`)}
            </a>
          ))}
        </nav>

        {/* 1. Research objective (confidential) */}
        <section className="flex flex-col gap-3">
          {step(1, 'objective')}
          <p className="text-dense text-ink-muted">{t('confidential')}</p>
          {designer ? (
            <ActionForm action={saveObjective} submitLabel={t('save')}>
              <Hidden values={{ programId: id }} />
              <div className="grid gap-3 md:grid-cols-2">
                <TextArea
                  label={t('obj.question')}
                  name="research_question"
                  defaultValue={conf.data?.research_question ?? ''}
                />
                <TextArea
                  label={t('obj.hypothesis')}
                  name="hypothesis"
                  defaultValue={conf.data?.hypothesis ?? ''}
                />
                <TextArea
                  label={t('obj.capability')}
                  name="target_capability"
                  defaultValue={conf.data?.target_capability ?? ''}
                />
                <TextArea
                  label={t('obj.use')}
                  name="intended_use"
                  defaultValue={conf.data?.intended_use ?? ''}
                />
              </div>
            </ActionForm>
          ) : (
            <p className="text-body">{conf.data?.research_question}</p>
          )}
        </section>

        {/* 2. Model prediction */}
        <section className="flex flex-col gap-3">
          {step(2, 'prediction')}
          <p className="text-dense text-ink-muted">{t('predictionHelp')}</p>
          {(preds.data ?? []).map((p) => (
            <div
              key={p.id}
              className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-3 text-dense"
            >
              <span>
                {p.provider} / {p.model_id} · {t('rubric', { version: p.rubric_version })}
                {p.confidence !== null && ` · ${t('confidence', { value: String(p.confidence) })}`}
              </span>
              <span className="text-ink-muted">{p.prompt}</span>
              <code className="overflow-x-auto font-mono text-caption">
                {JSON.stringify(p.predictions)}
              </code>
              {p.locked_at ? (
                <Badge tone="ok">
                  {t('locked', {
                    time: format.dateTime(new Date(p.locked_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                    sha: p.sha256?.slice(0, 12) ?? '',
                  })}
                </Badge>
              ) : (
                designer && (
                  <ActionForm action={lockPrediction} submitLabel={t('lock')}>
                    <Hidden values={{ id: p.id, programId: id }} />
                  </ActionForm>
                )
              )}
            </div>
          ))}
          {editable && (
            <details className="rounded-md border border-rule bg-surface p-3">
              <summary className="cursor-pointer text-dense font-medium">
                {t('addPrediction')}
              </summary>
              <ActionForm action={savePrediction} submitLabel={t('save')} reset className="mt-3">
                <Hidden values={hidden} />
                <div className="grid gap-3 md:grid-cols-3">
                  <TextInput label={t('pred.provider')} name="provider" required />
                  <TextInput label={t('pred.model')} name="model_id" required />
                  <TextInput label={t('pred.when')} name="predicted_at" type="datetime-local" />
                  <TextArea label={t('pred.system')} name="system_instructions" />
                  <TextArea label={t('pred.prompt')} name="prompt" required />
                  <TextArea label={t('pred.context')} name="context" />
                  <TextArea label={t('pred.tools')} name="tools" />
                  <TextArea
                    label={t('pred.config')}
                    name="config"
                    defaultValue="{}"
                    help={t('pred.configHelp')}
                  />
                  <TextArea label={t('pred.response')} name="response" />
                  <TextArea
                    label={t('pred.structured')}
                    name="predictions"
                    defaultValue="{}"
                    help={t('pred.structuredHelp')}
                  />
                  <TextInput
                    label={t('pred.confidence')}
                    name="confidence"
                    inputMode="decimal"
                    help="0–1"
                  />
                  <TextInput label={t('pred.rubric')} name="rubric_version" required />
                </div>
              </ActionForm>
            </details>
          )}
        </section>

        {/* 3. Variables */}
        <section className="flex flex-col gap-3">
          {step(3, 'variables')}
          {/* Focusable so keyboard users can scroll the table sideways (WCAG 2.1.1). */}
          <div
            className="overflow-x-auto rounded-md border border-rule bg-surface"
            tabIndex={0}
            role="region"
            aria-labelledby="variables"
          >
            <table className="w-full text-left text-dense">
              <thead className="border-b border-rule text-ink-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('var.name')}</th>
                  <th className="px-3 py-2 font-medium">{t('var.role')}</th>
                  <th className="px-3 py-2 font-medium">{t('var.type')}</th>
                  <th className="px-3 py-2 font-medium">{t('var.targetLevels')}</th>
                  <th className="px-3 py-2 font-medium">{t('var.stage')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {variables.map((x) => (
                  <tr key={x.id} className="align-top">
                    <td className="px-3 py-2">
                      {x.name} <span className="font-mono text-ink-muted">{x.key}</span>
                      {editable && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-accent">{t('edit')}</summary>
                          <ActionForm
                            action={saveVariable}
                            submitLabel={t('save')}
                            className="mt-2 min-w-[640px]"
                          >
                            {variableFields(x)}
                          </ActionForm>
                          <ActionForm
                            action={deleteVariable}
                            submitLabel={t('remove')}
                            variant="tertiary"
                            className="mt-2"
                          >
                            <Hidden values={{ id: x.id, programId: id }} />
                          </ActionForm>
                        </details>
                      )}
                    </td>
                    <td className="px-3 py-2">{t(`roles.${x.role}`)}</td>
                    <td className="px-3 py-2">{t(`types.${x.data_type}`)}</td>
                    <td className="px-3 py-2 font-mono">
                      {x.levels?.length ? x.levels.join(', ') : (x.target ?? '')} {x.unit ?? ''}
                      {x.tolerance !== null ? ` ± ${x.tolerance}` : ''}
                    </td>
                    <td className="px-3 py-2">{t(`stages.${x.stage}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editable && <ParameterPicker programId={id} chosen={picked?.id ?? null} />}
          {editable && (
            <details
              id="add-variable"
              className="rounded-md border border-rule bg-surface p-3"
              open={picked !== null}
            >
              <summary className="cursor-pointer text-dense font-medium">
                {t('addVariable')}
              </summary>
              {picked && (
                <p className="mt-2 text-dense text-ink-muted">
                  {t('catalog.prefilled', { name: picked.name })}
                </p>
              )}
              <ActionForm
                action={saveVariable}
                submitLabel={t('addVariable')}
                reset
                className="mt-3"
              >
                {variableFields(picked ? fromCatalog(picked, variables.length) : undefined)}
              </ActionForm>
            </details>
          )}
        </section>

        {/* 4. Design matrix */}
        <section className="flex flex-col gap-3">
          {step(4, 'design')}
          {editable && (
            <ActionForm
              action={generateDesign}
              submitLabel={t('generate')}
              className="max-w-[720px]"
            >
              <Hidden values={hidden} />
              <div className="flex flex-wrap items-end gap-3">
                <TextInput
                  label={t('replicates')}
                  name="replicates"
                  inputMode="numeric"
                  defaultValue="3"
                  className="w-32"
                />
                <Check label={t('includeControl')} name="control" defaultChecked />
              </div>
              <p className="text-dense text-ink-muted">{t('generateHelp')}</p>
            </ActionForm>
          )}
          {conditions.length > 0 && (
            <div
              className="overflow-x-auto rounded-md border border-rule bg-surface"
              tabIndex={0}
              role="region"
              aria-labelledby="design"
            >
              <table className="w-full text-left text-dense">
                <thead className="border-b border-rule text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('condition')}</th>
                    <th className="px-3 py-2 font-medium">{t('replicates')}</th>
                    {(orgs.data ?? []).map((o) => (
                      <th key={o.id} className="px-3 py-2 font-medium font-mono">
                        {o.code}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {conditions.map((c) => (
                    <tr key={c.id} className="align-top">
                      <td className="px-3 py-2">
                        <span className="font-mono">{c.code}</span> · {c.label}
                        {editable && (
                          <ActionForm
                            action={deleteCondition}
                            submitLabel={t('removeCondition', { code: c.code })}
                            variant="tertiary"
                          >
                            <Hidden values={{ id: c.id, programId: id }} />
                          </ActionForm>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {editable ? (
                          <ActionForm action={saveCondition} submitLabel={t('save')}>
                            <Hidden values={{ id: c.id, programId: id }} />
                            <TextInput
                              label={t('replicates')}
                              name="replicates"
                              defaultValue={c.replicates}
                              inputMode="numeric"
                              className="w-24"
                            />
                          </ActionForm>
                        ) : (
                          c.replicates
                        )}
                      </td>
                      {(orgs.data ?? []).map((o) => {
                        const a = (allocs.data ?? []).find(
                          (x) => x.design_condition_id === c.id && x.organization_id === o.id,
                        );
                        return (
                          <td key={o.id} className="px-3 py-2">
                            {editable ? (
                              <ActionForm action={saveAllocation} submitLabel={t('save')}>
                                <Hidden
                                  values={{ ...hidden, conditionId: c.id, organizationId: o.id }}
                                />
                                <TextInput
                                  // Keyed on the saved value, so a suggested allocation replaces it.
                                  key={a?.runs ?? 0}
                                  label={t('runsAt', { code: o.code, condition: c.code })}
                                  name="runs"
                                  defaultValue={a?.runs ?? 0}
                                  inputMode="numeric"
                                  className="w-24"
                                />
                              </ActionForm>
                            ) : (
                              (a?.runs ?? '—')
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {editable &&
          (warnings.data ?? []).some(
            (w) => w.kind === 'site_confounded' || w.kind === 'unbalanced_allocation',
          ) && (
            <ActionForm action={balanceAllocation} submitLabel={t('balance')}>
              <Hidden values={hidden} />
              <p className="text-dense text-ink-muted">{t('balanceHelp')}</p>
            </ActionForm>
          )}

        {/* Run order: decided before publishing, when the planned runs are created. */}
        {conditions.length > 0 && (
          <section aria-labelledby="run-order" className="flex flex-col gap-2">
            <h3 id="run-order" className="text-body font-semibold">
              {t('runOrderTitle')}
            </h3>
            <p className="text-dense text-ink-muted">
              {current.randomise_run_order ? t('runOrderRandom') : t('runOrderByCondition')}
            </p>
            {editable && (
              <ActionForm action={setRunOrder} submitLabel={t('save')}>
                <Hidden values={hidden} />
                <Check
                  label={t('randomiseRunOrder')}
                  name="randomise"
                  defaultChecked={current.randomise_run_order}
                />
              </ActionForm>
            )}
          </section>
        )}

        {/* Batch sheet: the recipe and process steps (decision 0006). */}
        <BatchSheetDesigner
          programId={id}
          versionId={v}
          editable={editable}
          conditions={conditions}
          fields={variables
            .filter((x) => x.stage !== 'observation')
            .map((x) => ({ key: x.key, name: x.name, judgment: x.role === 'judgment' }))}
        />

        {/* 5. Sampling plan */}
        <section className="flex flex-col gap-3">
          {step(5, 'sampling')}
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(groups.data ?? []).map((g) => (
              <li
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body"
              >
                <span>
                  {g.name} · {t('perRun', { n: g.samples_per_run })} · {g.container} · {g.storage}
                </span>
                {editable && (
                  <ActionForm
                    action={deleteSampleGroup}
                    submitLabel={t('remove')}
                    variant="tertiary"
                  >
                    <Hidden values={{ id: g.id, programId: id }} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {editable && (
            <ActionForm action={saveSampleGroup} submitLabel={t('addGroup')} reset>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-4">
                <TextInput label={t('group.name')} name="name" required />
                <TextInput
                  label={t('group.perRun')}
                  name="samples_per_run"
                  inputMode="numeric"
                  defaultValue="1"
                />
                <TextInput label={t('group.container')} name="container" />
                <TextInput label={t('group.storage')} name="storage" />
              </div>
            </ActionForm>
          )}
        </section>

        {/* 6. Observation schedule */}
        <section className="flex flex-col gap-3">
          {step(6, 'schedule')}
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(tmpls.data ?? []).map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body"
              >
                <span>
                  <span className="font-medium">
                    {o.sample_group_id
                      ? ((groups.data ?? []).find((g) => g.id === o.sample_group_id)?.name ?? '')
                      : t('obs.allKinds')}
                  </span>{' '}
                  · {t('day', { day: o.day_offset })}
                  {wholeMonths(o.day_offset) !== null &&
                    ` (${t('obs.months', { months: wholeMonths(o.day_offset) ?? 0 })})`}{' '}
                  · {t('window', { window: o.window_days, late: o.late_limit_days })} ·{' '}
                  {o.variable_keys.join(', ')}
                  {o.photo_required ? ` · ${t('photo')}` : ''}
                  {o.label_in_photo ? ` · ${t('labelInPhoto')}` : ''}
                  {o.video_required ? ` · ${t('video')}` : ''}
                  {o.optional ? ` · ${t('optional')}` : ''}
                </span>
                {editable && (
                  <ActionForm
                    action={deleteObservationTemplate}
                    submitLabel={t('remove')}
                    variant="tertiary"
                  >
                    <Hidden values={{ id: o.id, programId: id }} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {editable && (
            <ActionForm action={saveObservationTemplate} submitLabel={t('addObservation')} reset>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-4">
                <Select
                  label={t('obs.kind')}
                  name="sample_group_id"
                  options={[
                    { value: '', label: t('obs.allKinds') },
                    ...(groups.data ?? []).map((g) => ({ value: g.id, label: g.name })),
                  ]}
                />
                <TextInput label={t('obs.day')} name="day_offset" inputMode="numeric" required />
                <Select
                  label={t('obs.unit')}
                  name="offset_unit"
                  options={(['days', 'weeks', 'months'] as const).map((u) => ({
                    value: u,
                    label: t(`obs.units.${u}`),
                  }))}
                />
                <TextInput
                  label={t('obs.window')}
                  name="window_days"
                  inputMode="numeric"
                  defaultValue="1"
                />
                <TextInput
                  label={t('obs.late')}
                  name="late_limit_days"
                  inputMode="numeric"
                  defaultValue="2"
                />
                <div className="flex flex-col">
                  <Check label={t('obs.photo')} name="photo_required" defaultChecked />
                  <Check label={t('obs.label')} name="label_in_photo" />
                  <Check label={t('obs.video')} name="video_required" />
                  <Check label={t('obs.optional')} name="optional" />
                </div>
              </div>
              <fieldset className="flex flex-wrap gap-x-4">
                <legend className="text-dense font-medium">{t('obs.measured')}</legend>
                {dependentKeys.map((x) => (
                  <Check
                    key={x.key}
                    label={x.name}
                    name="variable_keys"
                    value={x.key}
                    defaultChecked
                  />
                ))}
              </fieldset>
            </ActionForm>
          )}
        </section>

        {/* 7. Acceptance, safety, photography and guidelines */}
        <section className="flex flex-col gap-3">
          {step(7, 'acceptance')}
          {editable ? (
            <ActionForm action={saveProtocolText} submitLabel={t('save')}>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-3">
                <TextArea
                  label={t('acceptanceCriteria')}
                  name="acceptance_criteria"
                  defaultValue={current.acceptance_criteria}
                />
                <TextArea
                  label={t('safetyStop')}
                  name="safety_stop"
                  defaultValue={current.safety_stop}
                />
                <TextArea
                  label={t('photoProtocol')}
                  name="photo_protocol"
                  defaultValue={current.photo_protocol}
                />
              </div>
            </ActionForm>
          ) : (
            <dl className="grid gap-2 text-body">
              <dt className="text-dense text-ink-muted">{t('acceptanceCriteria')}</dt>
              <dd>{current.acceptance_criteria}</dd>
              <dt className="text-dense text-ink-muted">{t('safetyStop')}</dt>
              <dd>{current.safety_stop}</dd>
            </dl>
          )}
          <h3 className="text-body font-semibold">{t('guidelines')}</h3>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(guides.data ?? []).map((g) => (
              <li
                key={g.id}
                className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-body"
              >
                <span>
                  <Badge tone="neutral">{t(`guidelineKinds.${g.kind}`)}</Badge>{' '}
                  <span className="whitespace-pre-line">{g.body}</span>
                </span>
                {editable && (
                  <ActionForm action={deleteGuideline} submitLabel={t('remove')} variant="tertiary">
                    <Hidden values={{ id: g.id, programId: id }} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {editable && (
            <ActionForm action={saveGuideline} submitLabel={t('addGuideline')} reset>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-[200px_1fr]">
                <Select
                  label={t('guidelineKind')}
                  name="kind"
                  options={GUIDELINE_KINDS.map((k) => ({
                    value: k,
                    label: t(`guidelineKinds.${k}`),
                  }))}
                />
                <TextArea label={t('guidelineBody')} name="body" />
              </div>
            </ActionForm>
          )}
          <h3 className="text-body font-semibold">{t('guidelineFiles.title')}</h3>
          <p className="text-dense text-ink-muted">{t('guidelineFiles.help')}</p>
          <GuidelineFiles files={guideFiles.data ?? []} />
          {editable && (guideFiles.data ?? []).length > 0 && (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(guideFiles.data ?? []).map((f) => (
                <li
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-dense"
                >
                  <span>
                    <Badge tone="neutral">{t(`guidelineFiles.kinds.${f.kind}`)}</Badge>{' '}
                    {f.caption || f.file_name}
                    {!f.received_at && (
                      <span className="text-warn"> · {t('guidelineFiles.notArrived')}</span>
                    )}
                  </span>
                  <ActionForm
                    action={removeGuidelineFile}
                    submitLabel={t('remove')}
                    variant="tertiary"
                  >
                    <Hidden values={{ id: f.id, programId: id }} />
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          {editable && <GuidelineFileUpload programId={id} versionId={v} />}
        </section>

        {/* 8. Review and publish */}
        <section className="flex flex-col gap-3">
          {step(8, 'review')}
          <h3 className="text-body font-semibold">
            {t('warnings', { count: (warnings.data ?? []).length })}
          </h3>
          <p className="text-dense text-ink-muted">{t('warningsHelp')}</p>
          {(warnings.data ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noWarnings')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {(warnings.data ?? []).map((w) => (
                <li
                  key={`${w.kind}:${w.detail}`}
                  className="flex flex-col gap-2 rounded-md border border-warn bg-warn-tint p-3"
                >
                  <span className="text-body">
                    <strong>{t(`warningKinds.${w.kind}`)}</strong> · {w.detail}
                  </span>
                  {w.acknowledged ? (
                    <span className="text-dense">
                      {t('acknowledged', { reason: w.reason ?? '' })}
                    </span>
                  ) : (
                    editable && (
                      <ActionForm action={acknowledgeWarning} submitLabel={t('acknowledge')}>
                        <Hidden values={{ ...hidden, kind: w.kind, detail: w.detail }} />
                        <TextInput label={t('reason')} name="reason" required />
                      </ActionForm>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
          <h3 className="text-body font-semibold">{t('approvals')}</h3>
          {program.program_type === 'real' ? (
            programApprovals.length === 0 ? (
              <p className="text-body text-ink-muted">{t('noApprovals')}</p>
            ) : (
              <ul className="flex flex-col gap-1 text-dense">
                {programApprovals.map((a) => (
                  <li key={a.id}>
                    {t('approvalLine', {
                      version:
                        (versions ?? []).find((x) => x.id === a.protocol_version_id)?.version ?? '',
                      expert: a.profiles?.full_name || a.profiles?.email || '',
                      time: format.dateTime(new Date(a.approved_at), { dateStyle: 'medium' }),
                      scope: a.scope,
                    })}
                    {a.limitations ? ` · ${t('limitations', { text: a.limitations })}` : ''}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <p className="text-dense text-ink-muted">{t('approvalOptional')}</p>
          )}
          {editable && (
            <div className="flex flex-col gap-4">
              {openWarnings > 0 && (
                <p className="text-dense text-warn">{t('openWarnings', { count: openWarnings })}</p>
              )}
              <ActionForm
                action={publishVersion}
                submitLabel={t('publish', { version: current.version })}
                variant="primary"
                size="operator"
              >
                <Hidden values={hidden} />
                <p className="text-dense text-ink-muted">{t('publishHelp')}</p>
              </ActionForm>
            </div>
          )}
          {designer && (
            <details className="rounded-md border border-rule bg-surface p-3">
              <summary className="cursor-pointer text-dense font-medium">
                {t('saveTemplate')}
              </summary>
              <ActionForm
                action={saveAsTemplate}
                submitLabel={t('saveTemplate')}
                reset
                className="mt-3"
              >
                <Hidden values={hidden} />
                <TextInput label={t('templateName')} name="name" required />
              </ActionForm>
            </details>
          )}
          {(templates.data ?? []).length > 0 && (
            <p className="text-dense text-ink-muted">
              {t('templatesExist', { count: (templates.data ?? []).length })}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
