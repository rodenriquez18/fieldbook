import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { setSecondApprovalThreshold } from '@/lib/payments/actions';
import { formatMoney } from '@/lib/payments/money';
import { createClient } from '@/lib/supabase/server';
import { datafieldRoles } from '@/lib/work/staff';

/**
 * Payments across manufacturers (spec: Payments): what is payable, paid and outstanding per
 * assignment of a real program. Synthetic programs never appear: they have no real money.
 */
export default async function PaymentsPage() {
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  if (!roles.some((r) => ['payment_approver', 'finance', 'admin'].includes(r))) notFound();
  const t = await getTranslations('Payments');
  const supabase = await createClient();
  const [{ data: rows }, { data: thresholds }] = await Promise.all([
    supabase.rpc('payment_overview', {}),
    supabase
      .from('payment_settings')
      .select('currency, second_approval_threshold_minor')
      .order('currency'),
  ]);
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('help')}</p>
        {(rows ?? []).length === 0 ? (
          <p className="text-body text-ink-muted">{t('none')}</p>
        ) : (
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(rows ?? []).map((r) => (
              <li key={r.assignment_id}>
                <Link
                  prefetch={false}
                  href={`/payments/${r.assignment_id}`}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                >
                  <span className="text-body">
                    <span className="font-mono">{r.organization_code}</span> ·{' '}
                    {t('program', { code: r.program_code })}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-dense tabular-nums">
                    {t('outstanding', { amount: formatMoney(r.outstanding_minor, r.currency) })}
                    {r.open_items > 0 && (
                      <Badge tone="bad">{t('openItems', { count: r.open_items })}</Badge>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <section aria-labelledby="threshold" className="flex flex-col gap-3">
          <h2 id="threshold" className="text-title font-semibold">
            {t('thresholdTitle')}
          </h2>
          <p className="text-dense text-ink-muted">{t('thresholdHelp')}</p>
          <ul className="text-dense">
            {(thresholds ?? []).map((x) => (
              <li key={x.currency}>{formatMoney(x.second_approval_threshold_minor, x.currency)}</li>
            ))}
          </ul>
          {roles.includes('admin') && (
            <ActionForm action={setSecondApprovalThreshold} submitLabel={t('setThreshold')}>
              <div className="grid gap-3 md:grid-cols-2">
                <TextInput
                  label={t('currency')}
                  name="currency"
                  defaultValue="USD"
                  maxLength={3}
                  required
                />
                <TextInput
                  label={t('thresholdAmount')}
                  name="amount"
                  inputMode="decimal"
                  required
                />
              </div>
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}
