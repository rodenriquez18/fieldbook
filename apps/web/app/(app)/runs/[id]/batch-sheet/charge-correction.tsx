'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { correctBatchCharge } from '@/lib/work/actions';
import type { ChargeableLot } from '@/lib/work/batch';

const OTHER_LOT = 'other';

/** Correct one batch charge (amount or lot) with a reason; the run goes back to review. */
export function ChargeCorrection({
  chargeId,
  runId,
  name,
  unit,
  lots,
}: {
  chargeId: string;
  runId: string;
  name: string;
  unit: string;
  lots: readonly ChargeableLot[];
}) {
  const t = useTranslations('Work.batch');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [receiptId, setReceiptId] = useState(OTHER_LOT);
  const [lot, setLot] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open)
    return (
      <Button type="button" variant="tertiary" onClick={() => setOpen(true)}>
        {t('correct', { name })}
      </Button>
    );

  function submit() {
    const q = Number(quantity.replace(',', '.'));
    if (!Number.isFinite(q) || q <= 0) return setError(t('amountRequired'));
    if (receiptId === OTHER_LOT && !lot.trim()) return setError(t('lotRequired'));
    if (!reason.trim()) return setError(t('reasonRequired'));
    setError(null);
    start(async () => {
      const r = await correctBatchCharge({
        chargeId,
        runId,
        entry: {
          quantity: q,
          ...(receiptId === OTHER_LOT ? { lot: lot.trim() } : { receipt_id: receiptId }),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
        reason: reason.trim(),
      });
      if (r.ok) {
        setOpen(false);
        router.refresh();
      } else setError(r.message);
    });
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-3 print:hidden"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <Field
        label={t('charged', { name, unit })}
        inputMode="decimal"
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={`fix-lot-${chargeId}`} className="text-dense font-medium">
          {t('lotFor', { name })}
        </label>
        <select
          id={`fix-lot-${chargeId}`}
          className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body"
          value={receiptId}
          onChange={(e) => setReceiptId(e.target.value)}
        >
          <option value={OTHER_LOT}>{t('otherLot')}</option>
          {lots.map((l) => (
            <option key={l.receiptId} value={l.receiptId}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      {receiptId === OTHER_LOT && (
        <Field
          label={t('lotNumber', { name })}
          value={lot}
          onChange={(e) => setLot(e.target.value)}
        />
      )}
      <Field
        label={t('chargeNote', { name })}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Field
        label={t('reason')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
      />
      {error && (
        <p role="alert" className="text-dense text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? t('sending') : t('saveCorrection')}
        </Button>
        <Button type="button" variant="tertiary" onClick={() => setOpen(false)}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
