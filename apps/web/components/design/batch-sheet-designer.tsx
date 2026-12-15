import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextInput } from '@/components/design/inputs';
import {
  deleteIngredient,
  deleteProcessStep,
  saveIngredient,
  saveProcessStep,
  setConditionFormula,
} from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';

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
}: {
  programId: string;
  versionId: string;
  editable: boolean;
  conditions: readonly { id: string; code: string; formula: unknown }[];
}) {
  const t = await getTranslations('Design.batch');
  const supabase = await createClient();
  const [ingredients, steps, equipment] = await Promise.all([
    supabase
      .from('formula_ingredients')
      .select('id, key, name, unit, quantity, tolerance_pct, specification')
      .eq('protocol_version_id', versionId)
      .order('sort_order')
      .order('key'),
    supabase
      .from('process_steps')
      .select('id, step_number, instruction, approved_equipment(name, model)')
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
                <span className="font-semibold tabular-nums">{s.step_number}.</span> {s.instruction}
                {s.approved_equipment && (
                  <span className="block text-dense text-ink-muted">
                    {t('onEquipment', {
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
          </div>
        </ActionForm>
      )}
    </section>
  );
}
