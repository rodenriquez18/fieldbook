'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useDraft } from '@/lib/work/drafts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import {
  applies,
  FieldInput,
  toEntry,
  type Draft,
  type Entry,
  type FormVariable,
} from '@/components/work/field-input';
import { logProduction } from '@/lib/work/actions';
import { outsideTolerance, type BatchIngredient, type ChargeableLot } from '@/lib/work/batch';

export type ProductionVariable = FormVariable;

/** An instrument from the company's equipment register, offered for numeric values (M9). */
export interface Instrument {
  readonly id: string;
  readonly name: string;
  readonly calibrated: boolean;
}

const numeric = (v: FormVariable) => v.dataType === 'number' || v.dataType === 'integer';

/** What the operator typed for one ingredient: amount, a received lot (or another lot), note. */
interface ChargeDraft {
  quantity?: string;
  receiptId?: string;
  lot?: string;
  note?: string;
}
const OTHER_LOT = 'other';

/**
 * Log production (spec: Operator experience > Logging a production run): the condition's targets
 * are shown read-only beside each actual; deviations and out-of-range values need a short note
 * (QA-006, QA-007); impossible values are refused. Every field type is supported. The request id
 * stays the same across retries, so a double tap never logs twice. `preview` renders the form
 * exactly as an operator sees it, without submitting (designer preview). Numeric values can name
 * the instrument they were read from; one whose calibration has expired is accepted and flagged.
 */
export function ProductionForm({
  runId,
  variables,
  instruments = [],
  ingredients = [],
  lots = [],
  preview = false,
  userId,
}: {
  runId: string;
  variables: ProductionVariable[];
  instruments?: readonly Instrument[];
  /** The batch sheet recipe for this run's condition (decision 0006); empty when there is none. */
  ingredients?: readonly BatchIngredient[];
  /** The company's received lots that may be charged. */
  lots?: readonly ChargeableLot[];
  preview?: boolean;
  /** The signed-in user, for the draft saved on this device (none in the designer's preview). */
  userId?: string;
}) {
  const t = useTranslations('Work.production');
  const f = useTranslations('Work.fields');
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [used, setUsed] = useState<Record<string, string>>({});
  const [charges, setCharges] = useState<Record<string, ChargeDraft>>({});
  const b = useTranslations('Work.batch');
  const [producedAt, setProducedAt] = useState(() => {
    const d = new Date();
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // EC-01: the draft saves itself every few seconds and comes back if the form is reopened.
  const draft = useDraft(
    preview ? null : userId,
    `production:${runId}`,
    { producedAt, drafts, used, charges },
    (d) => {
      setProducedAt(d.producedAt);
      setDrafts(d.drafts);
      setUsed(d.used);
      setCharges(d.charges ?? {});
    },
  );

  function submit() {
    const nextErrors: Record<string, string> = {};
    const payload: Record<string, Entry> = {};
    for (const v of variables) {
      const r = toEntry(v, drafts[v.key], drafts, f);
      if (r.error) nextErrors[v.key] = r.error;
      else if (r.entry) {
        const instrument = used[v.key];
        if (numeric(v) && v.config.requires_equipment && !instrument)
          nextErrors[v.key] = t('instrumentRequired');
        else payload[v.key] = instrument ? { ...r.entry, equipment_id: instrument } : r.entry;
      }
    }
    const chargePayload: Record<
      string,
      { quantity: number; lot?: string; receipt_id?: string; note?: string }
    > = {};
    for (const i of ingredients) {
      const c = charges[i.key] ?? {};
      const quantity = Number((c.quantity ?? '').replace(',', '.'));
      const fromReceipt = c.receiptId && c.receiptId !== OTHER_LOT ? c.receiptId : undefined;
      const lot = (c.lot ?? '').trim();
      const note = (c.note ?? '').trim();
      if (!c.quantity || !Number.isFinite(quantity) || quantity <= 0)
        nextErrors[`charge:${i.key}`] = b('amountRequired');
      else if (!fromReceipt && !lot) nextErrors[`charge:${i.key}`] = b('lotRequired');
      else if (outsideTolerance(quantity, i.formulaQuantity, i.tolerancePct) && !note)
        nextErrors[`charge:${i.key}`] = b('noteRequired');
      else
        chargePayload[i.key] = {
          quantity,
          ...(fromReceipt ? { receipt_id: fromReceipt } : { lot }),
          ...(note ? { note } : {}),
        };
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    start(async () => {
      const r = await logProduction({
        // The phone's clock as it sends (ADR 0009), not when the record was made.
        deviceNow: new Date().toISOString(),
        runId,
        requestId,
        producedAt: new Date(producedAt).toISOString(),
        values: payload,
        charges: chargePayload,
      });
      if (r.ok) {
        await draft.clear();
        router.refresh();
      } else setServerError(r.message);
    });
  }

  return (
    <form
      className="flex max-w-[720px] flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview) submit();
      }}
      noValidate
    >
      {draft.restoredAt && (
        <p role="status" className="text-dense text-ink-muted">
          {t('draftRestored')}
        </p>
      )}
      <Field
        label={t('producedAt')}
        type="datetime-local"
        value={producedAt}
        onChange={(e) => setProducedAt(e.target.value)}
        required
      />
      {variables
        .filter((v) => applies(v, drafts))
        .map((v) => (
          <div key={v.key} className="flex flex-col gap-2">
            <FieldInput
              v={numeric(v) ? { ...v, name: t('actualOf', { name: v.name }) } : v}
              draft={drafts[v.key]}
              onChange={(d) => setDrafts({ ...drafts, [v.key]: d })}
              error={errors[v.key]}
            />
            {numeric(v) && (instruments.length > 0 || v.config.requires_equipment) && (
              <div className="flex flex-col gap-1">
                <label htmlFor={`instrument-${v.key}`} className="text-dense font-medium">
                  {t('instrumentFor', { name: v.name })}
                </label>
                <select
                  id={`instrument-${v.key}`}
                  className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
                  value={used[v.key] ?? ''}
                  onChange={(e) => setUsed({ ...used, [v.key]: e.target.value })}
                >
                  <option value="">
                    {v.config.requires_equipment ? t('instrumentChoose') : t('instrumentNone')}
                  </option>
                  {instruments.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.calibrated ? i.name : t('instrumentExpired', { name: i.name })}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        ))}
      {ingredients.length > 0 && (
        <fieldset className="flex flex-col gap-4 rounded-md border border-rule bg-surface p-4">
          <legend className="px-1 text-body font-semibold">{b('chargesTitle')}</legend>
          <p className="text-dense text-ink-muted">{b('chargesHelp')}</p>
          {ingredients.map((i) => {
            const c = charges[i.key] ?? {};
            const set = (patch: Partial<ChargeDraft>) =>
              setCharges({ ...charges, [i.key]: { ...c, ...patch } });
            const err = errors[`charge:${i.key}`];
            const other = !c.receiptId || c.receiptId === OTHER_LOT;
            return (
              <div
                key={i.key}
                className="flex flex-col gap-2 border-t border-rule pt-3 first:border-t-0 first:pt-0"
              >
                <p className="text-body font-medium">
                  {i.name}{' '}
                  <span className="font-normal text-ink-muted tabular-nums">
                    {i.tolerancePct === null
                      ? b('formula', { amount: i.formulaQuantity, unit: i.unit })
                      : b('formulaTolerance', {
                          amount: i.formulaQuantity,
                          unit: i.unit,
                          tolerance: i.tolerancePct,
                        })}
                  </span>
                </p>
                {i.specification && <p className="text-dense text-ink-muted">{i.specification}</p>}
                {i.coaRequired && <p className="text-dense text-ink-muted">{b('coaRequired')}</p>}
                <Field
                  label={b('charged', { name: i.name, unit: i.unit })}
                  inputMode="decimal"
                  value={c.quantity ?? ''}
                  onChange={(e) => set({ quantity: e.target.value })}
                  required
                />
                <div className="flex flex-col gap-1">
                  <label htmlFor={`lot-${i.key}`} className="text-dense font-medium">
                    {b('lotFor', { name: i.name })}
                  </label>
                  <select
                    id={`lot-${i.key}`}
                    className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal"
                    value={c.receiptId ?? OTHER_LOT}
                    onChange={(e) => set({ receiptId: e.target.value })}
                  >
                    <option value={OTHER_LOT}>{b('otherLot')}</option>
                    {lots.map((l) => (
                      <option key={l.receiptId} value={l.receiptId}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                {other && (
                  <Field
                    label={b('lotNumber', { name: i.name })}
                    value={c.lot ?? ''}
                    onChange={(e) => set({ lot: e.target.value })}
                  />
                )}
                <Field
                  label={b('chargeNote', { name: i.name })}
                  value={c.note ?? ''}
                  onChange={(e) => set({ note: e.target.value })}
                />
                {err && (
                  <p role="alert" className="text-dense text-bad">
                    {err}
                  </p>
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {serverError && (
        <p role="alert" className="text-dense text-bad">
          {serverError}
        </p>
      )}
      <Button type="submit" disabled={pending || preview}>
        {preview ? t('previewOnly') : pending ? t('sending') : t('submit')}
      </Button>
    </form>
  );
}
