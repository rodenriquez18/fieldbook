import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, Select, TextInput } from '@/components/design/inputs';
import {
  deleteIngredient,
  deleteProcessStep,
  saveIngredient,
  saveProcessStep,
  setConditionFormula,
} from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';
import { formatDuration } from '@/lib/work/steps';

/**
 * The recipe part of the batch sheet (decision 0006): ingredients with the amount per batch, each
 * condition's own amounts, and numbered process steps on Tenkara-approved equipment. QC checks are
 * the production variables above. Part of the version: locked on publish, covered by approval.
 */
export async function BatchSheetDesigner({
  programId,
  versionId,
  editable,
  conditions,
  fields = [],
}: {
  programId: string;
  versionId: string;
  editable: boolean;
  conditions: readonly { id: string; code: string; formula: unknown }[];
  /** Setup and production fields a step can record (ADR 0009). */
  fields?: readonly { key: string; name: string; judgment: boolean }[];
}) {
  const t = await getTranslations('Design.batch');
  const supabase = await createClient();
  const [ingredients, steps, equipment] = await Promise.all([
    supabase
      .from('formula_ingredients')
      .select('id, key, name, unit, quantity, tolerance_pct, specification, coa_required')
      .eq('protocol_version_id', versionId)
      .order('sort_order')
      .order('key'),
    supabase
      .from('process_steps')
      .select(
        'id, step_number, instruction, title, timed, planned_seconds, variable_keys, equipment_required, photo_required, video_required, approved_equipment(name, model)',
      )
      .eq('protocol_version_id', versionId)
      .order('step_number'),
    supabase
      .from('approved_equipment')
      .select('id, name, model')
      .is('retired_at', null)
      .order('name'),
  ]);
  const ings = ingredients.data ?? [];
  const hidden = { programId, versionId };
  const own = (c: { formula: unknown }, key: string) => {
    const f = (c.formula ?? {}) as Record<string, number>;
    return typeof f[key] === 'number' ? f[key] : null;
  };

  return (
    <section aria-labelledby="batch-sheet" className="flex flex-col gap-4">
      <h2 id="batch-sheet" className="scroll-mt-4 text-title font-semibold">
        {t('title')}
      </h2>
      <p className="text-dense text-ink-muted">{t('help')}</p>

      <h3 className="text-body font-semibold">{t('ingredients')}</h3>
      {ings.length === 0 ? (
        <p className="text-dense text-ink-muted">{t('noIngredients')}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-rule bg-surface">
          <table className="w-full text-dense">
            <thead className="bg-surface-sunken text-left">
              <tr>
                <th className="px-3 py-2">{t('ingredient')}</th>
                <th className="px-3 py-2">{t('perBatch')}</th>
                <th className="px-3 py-2">{t('tolerance')}</th>
                {conditions.map((c) => (
                  <th key={c.id} className="px-3 py-2">
                    {c.code}
                  </th>
                ))}
                {editable && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {ings.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2">
                    <span className="font-medium">{i.name}</span>{' '}
                    <span className="font-mono text-ink-muted">{i.key}</span>
                    {i.specification && (
                      <span className="block text-ink-muted">{i.specification}</span>
                    )}
                    {i.coa_required && (
                      <span className="block text-ink-muted">{t('coaRequiredTag')}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {i.quantity} {i.unit}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {i.tolerance_pct === null ? t('noLimit') : `± ${i.tolerance_pct} %`}
                  </td>
                  {conditions.map((c) => {
                    const amount = own(c, i.key);
                    return (
                      <td key={c.id} className="px-3 py-2 tabular-nums">
                        {editable ? (
                          <ActionForm action={setConditionFormula} submitLabel={t('set')}>
                            <Hidden
                              values={{ programId, conditionId: c.id, ingredientKey: i.key }}
                            />
                            <TextInput
                              label={t('amountFor', { code: c.code, name: i.name })}
                              name="quantity"
                              inputMode="decimal"
                              defaultValue={amount === null ? '' : String(amount)}
                              placeholder={String(i.quantity)}
                            />
                          </ActionForm>
                        ) : amount === null ? (
                          <span className="text-ink-muted">{i.quantity}</span>
                        ) : (
                          amount
                        )}
                      </td>
                    );
                  })}
                  {editable && (
                    <td className="px-3 py-2">
                      <ActionForm
                        action={deleteIngredient}
                        submitLabel={t('remove')}
                        variant="tertiary"
                      >
                        <Hidden values={{ id: i.id, programId }} />
                      </ActionForm>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && (
        <ActionForm action={saveIngredient} submitLabel={t('addIngredient')} reset>
          <Hidden values={hidden} />
          <div className="grid gap-3 md:grid-cols-3">
            <TextInput label={t('key')} name="key" required help={t('keyHelp')} />
            <TextInput label={t('name')} name="name" required />
            <TextInput label={t('unit')} name="unit" required />
            <TextInput label={t('quantity')} name="quantity" inputMode="decimal" required />
            <TextInput
              label={t('tolerancePct')}
              name="tolerance_pct"
              inputMode="decimal"
              help={t('toleranceHelp')}
            />
            <TextInput label={t('specification')} name="specification" />
            <Check label={t('coaRequired')} name="coa_required" />
          </div>
        </ActionForm>
      )}

      <h3 className="text-body font-semibold">{t('steps')}</h3>
      {(steps.data ?? []).length === 0 ? (
        <p className="text-dense text-ink-muted">{t('noSteps')}</p>
      ) : (
        <ol className="divide-y divide-rule rounded-md border border-rule bg-surface">
          {(steps.data ?? []).map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <span className="text-body">
                <span className="font-semibold tabular-nums">{s.step_number}.</span>{' '}
                {s.title && <span className="font-semibold">{s.title}: </span>}
                {s.instruction}
                {(s.timed ||
                  s.planned_seconds !== null ||
                  s.photo_required ||
                  s.video_required) && (
                  <span className="block text-dense text-ink-muted">
                    {[
                      s.timed ? t('timedTag') : null,
                      s.photo_required ? t('photoTag') : null,
                      s.video_required ? t('videoTag') : null,
                      s.planned_seconds !== null
                        ? t('planned', { time: formatDuration(s.planned_seconds) })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
                {s.variable_keys.length > 0 && (
                  <span className="block text-dense text-ink-muted">
                    {t('records', {
                      fields: s.variable_keys
                        .map((k) => fields.find((f) => f.key === k)?.name ?? k)
                        .join(', '),
                    })}
                  </span>
                )}
                {s.approved_equipment && (
                  <span className="block text-dense text-ink-muted">
                    {t(s.equipment_required ? 'requiresEquipment' : 'onEquipment', {
                      name: [s.approved_equipment.name, s.approved_equipment.model]
                        .filter(Boolean)
                        .join(' '),
                    })}
                  </span>
                )}
              </span>
              {editable && (
                <ActionForm action={deleteProcessStep} submitLabel={t('remove')} variant="tertiary">
                  <Hidden values={{ id: s.id, programId }} />
                </ActionForm>
              )}
            </li>
          ))}
        </ol>
      )}
      {editable && (
        <ActionForm action={saveProcessStep} submitLabel={t('addStep')} reset>
          <Hidden values={hidden} />
          <div className="grid gap-3 md:grid-cols-[120px_1fr_1fr]">
            <TextInput
              label={t('stepNumber')}
              name="step_number"
              inputMode="numeric"
              required
              defaultValue={String((steps.data ?? []).length + 1)}
            />
            <TextInput label={t('instruction')} name="instruction" required />
            <TextInput
              label={t('stepTitle')}
              name="title"
              help={t('stepTitleHelp')}
              maxLength={120}
            />
            <Select
              label={t('equipment')}
              name="approved_equipment_id"
              options={[
                { value: '', label: t('noEquipment') },
                ...(equipment.data ?? []).map((e) => ({
                  value: e.id,
                  label: [e.name, e.model].filter(Boolean).join(' '),
                })),
              ]}
            />
            <TextInput label={t('plannedSeconds')} name="planned_seconds" inputMode="numeric" />
            <Check label={t('timed')} name="timed" />
            <Check label={t('equipmentRequired')} name="equipment_required" />
            <Check label={t('photoRequired')} name="photo_required" />
            <Check label={t('videoRequired')} name="video_required" />
          </div>
          <fieldset className="flex flex-col gap-1">
            <legend className="text-dense font-medium">{t('recordsFields')}</legend>
            <p className="text-dense text-ink-muted">{t('recordsFieldsHelp')}</p>
            {fields.length === 0 ? (
              <p className="text-dense text-ink-muted">{t('noFields')}</p>
            ) : (
              <div className="grid gap-x-4 md:grid-cols-2">
                {fields.map((f) => (
                  <Check
                    key={f.key}
                    name="variable_keys"
                    value={f.key}
                    label={f.judgment ? `${f.name} (${t('judgmentTag')})` : f.name}
                  />
                ))}
              </div>
            )}
          </fieldset>
        </ActionForm>
      )}
    </section>
  );
}
