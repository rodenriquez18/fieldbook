import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextInput } from '@/components/design/inputs';
import { recordDeduction } from '@/lib/payments/actions';
import { formatMoney } from '@/lib/payments/money';
import { createClient } from '@/lib/supabase/server';

/**
 * SLA breaches and deductions for one assignment (decision 0006 step 6c). Breaches come from the
 * records; the suggestion applies the agreement's rates and cap. A payment approver decides each
 * deduction with a reason; the manufacturer sees the breaches, the suggestion and every deduction.
 */
export async function SlaSection({
  assignmentId,
  canDeduct,
}: {
  assignmentId: string;
  canDeduct: boolean;
}) {
  const t = await getTranslations('Sla');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: breaches }, { data: deductions }] = await Promise.all([
    supabase.rpc('sla_breaches', { p_assignment: assignmentId }),
    supabase
      .from('payment_deductions')
      .select('id, amount_minor, currency, suggested_minor, reason, created_at, runs ( code )')
      .eq('assignment_id', assignmentId)
      .order('created_at'),
  ]);
  const rows = breaches ?? [];
  if (rows.length === 0 && (deductions ?? []).length === 0) return null;
  const runs = [
    ...new Map(
      rows.map((b) => [
        b.run_id,
        {
          id: b.run_id,
          code: b.run_code,
          suggested: Number(b.run_suggested_minor),
          deducted: Number(b.run_deducted_minor),
          currency: b.currency,
        },
      ]),
    ).values(),
  ];

  return (
    <section aria-labelledby={`sla-${assignmentId}`} className="flex flex-col gap-3">
      <h2 id={`sla-${assignmentId}`} className="text-title font-semibold">
        {t('title')}
      </h2>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-rule bg-surface">
          <table className="w-full text-dense">
            <thead className="bg-surface-sunken text-left">
              <tr>
                <th className="px-3 py-2">{t('run')}</th>
                <th className="px-3 py-2">{t('breach')}</th>
                <th className="px-3 py-2">{t('rate')}</th>
                <th className="px-3 py-2 text-right">{t('amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {rows.map((b) => (
                <tr key={`${b.run_id}-${b.breach}`}>
                  <td className="px-3 py-2 font-mono">{b.run_code}</td>
                  <td className="px-3 py-2">{t(`kind.${b.breach}`, { n: b.detail })}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {b.rate_pct === null ? t('noRate') : `${b.rate_pct} %`}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatMoney(Number(b.amount_minor), b.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {runs.map((r) => (
        <p key={r.id} className="text-body">
          <span className="font-mono">{r.code}</span>{' '}
          {t('suggestion', {
            suggested: formatMoney(r.suggested, r.currency),
            deducted: formatMoney(r.deducted, r.currency),
          })}
        </p>
      ))}
      {canDeduct && runs.length > 0 && (
        <ActionForm action={recordDeduction} submitLabel={t('record')} reset>
          <Hidden values={{ assignmentId, currency: runs[0]?.currency ?? 'USD' }} />
          <div className="grid gap-3 md:grid-cols-3">
            <Select
              label={t('runLabel')}
              name="runId"
              options={runs.map((r) => ({
                value: r.id,
                label: `${r.code} · ${t('suggestedShort', { amount: formatMoney(r.suggested, r.currency) })}`,
              }))}
            />
            <TextInput label={t('amountLabel')} name="amount" inputMode="decimal" required />
            <TextInput label={t('reasonLabel')} name="reason" required />
          </div>
        </ActionForm>
      )}
      {(deductions ?? []).length > 0 && (
        <>
          <h3 className="text-body font-semibold">{t('deductions')}</h3>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(deductions ?? []).map((d) => (
              <li key={d.id} className="flex flex-col gap-1 px-4 py-3 text-body">
                <span>
                  <span className="font-mono">{d.runs?.code}</span>{' '}
                  <span className="font-medium tabular-nums">
                    −{formatMoney(Number(d.amount_minor), d.currency)}
                  </span>{' '}
                  <span className="text-dense text-ink-muted">
                    {format.dateTime(new Date(d.created_at), { dateStyle: 'medium' })}
                  </span>
                </span>
                <span className="text-dense">{d.reason}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
