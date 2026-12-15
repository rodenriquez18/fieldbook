import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextArea, TextInput } from '@/components/design/inputs';
import { InvoiceUpload } from '@/components/payments/document-upload';
import { PageHeader } from '@/components/shell/page-header';
import { SlaSection } from '@/components/payments/sla-section';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { confirmPayment, disputePayment, setEarningsVisibility } from '@/lib/payments/actions';
import { formatMoney, PAYMENT_TONE } from '@/lib/payments/money';
import { createClient } from '@/lib/supabase/server';

/**
 * The manufacturer's payments (spec: Payments > steps 5 to 7; Earnings visibility). The company
 * owner uploads invoices, confirms what arrived or says it hasn't, and decides whether other members
 * see earnings. Members without earnings visibility see none of it (QA-030).
 */
export default async function CompanyPaymentsPage() {
  const user = await requireActiveUser();
  const company = user.memberships.find((m) => m.organizationKind === 'manufacturer');
  if (!company) notFound();
  const owner = company.roles.includes('company_owner');
  const t = await getTranslations('Payments');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: overview }, { data: payments }, { data: notices }, { data: org }] =
    await Promise.all([
      supabase.rpc('payment_overview', {}),
      supabase
        .from('payments')
        .select(
          'id, assignment_id, amount_minor, currency, status, released_at, bank_reference, confirmed_amount_minor, dispute_reason',
        )
        .order('created_at', { ascending: false }),
      supabase
        .from('org_notices')
        .select('id, kind, created_at, payment_id')
        .eq('organization_id', company.organizationId)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('organizations')
        .select('earnings_visible_to_members')
        .eq('id', company.organizationId)
        .maybeSingle(),
    ]);
  const visible = owner || (org?.earnings_visible_to_members ?? false);
  const when = (d: string) => format.dateTime(new Date(d), { dateStyle: 'medium' });

  return (
    <>
      <PageHeader title={t('companyTitle')} />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        {!visible ? (
          <p className="text-body text-ink-muted">{t('hidden')}</p>
        ) : (
          <>
            {(notices ?? []).length > 0 && (
              <section aria-labelledby="notices" className="flex flex-col gap-2">
                <h2 id="notices" className="text-title font-semibold">
                  {t('noticesTitle')}
                </h2>
                <ul className="flex flex-col gap-2">
                  {(notices ?? []).map((n) => {
                    const p = (payments ?? []).find((x) => x.id === n.payment_id);
                    return (
                      <li
                        key={n.id}
                        className="rounded-md border border-info bg-info-tint px-4 py-3 text-body"
                      >
                        {t(`notice.${n.kind}`, {
                          amount: p ? formatMoney(p.amount_minor, p.currency) : '',
                        })}{' '}
                        · <span className="text-dense text-ink-muted">{when(n.created_at)}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {(overview ?? []).length === 0 && (
              <p className="text-body text-ink-muted">{t('nothingYet')}</p>
            )}
            {(overview ?? []).map((o) => (
              <section
                key={o.assignment_id}
                aria-labelledby={`a-${o.assignment_id}`}
                className="flex flex-col gap-3"
              >
                <h2 id={`a-${o.assignment_id}`} className="text-title font-semibold">
                  {t('program', { code: o.program_code })}
                </h2>
                <dl className="grid grid-cols-3 gap-3">
                  <div>
                    <dt className="text-dense text-ink-muted">{t('payable')}</dt>
                    <dd className="text-body tabular-nums">
                      {formatMoney(o.payable_minor, o.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-dense text-ink-muted">{t('paid')}</dt>
                    <dd className="text-body tabular-nums">
                      {formatMoney(o.paid_minor, o.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-dense text-ink-muted">{t('outstandingLabel')}</dt>
                    <dd className="text-body tabular-nums">
                      {formatMoney(o.outstanding_minor, o.currency)}
                    </dd>
                  </div>
                </dl>
                {o.outstanding_minor < 0 && <p className="text-dense text-bad">{t('owed')}</p>}
                {owner && o.invoice_required && o.outstanding_minor > 0 && (
                  <div className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4">
                    <p className="text-dense text-ink-muted">{t('invoiceHelp')}</p>
                    <InvoiceUpload assignmentId={o.assignment_id} />
                  </div>
                )}
                <ul className="flex flex-col gap-3">
                  {(payments ?? [])
                    .filter((p) => p.assignment_id === o.assignment_id)
                    .map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4"
                      >
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-body tabular-nums">
                            {formatMoney(p.amount_minor, p.currency)}
                          </span>
                          <Badge tone={PAYMENT_TONE[p.status] ?? 'neutral'}>
                            {t(`status.${p.status}`)}
                          </Badge>
                        </span>
                        {p.released_at && (
                          <span className="text-dense text-ink-muted">
                            {t('releasedOn', {
                              date: when(p.released_at),
                              reference: p.bank_reference ?? '',
                            })}
                          </span>
                        )}
                        {owner && (p.status === 'released' || p.status === 'disputed') && (
                          <div className="grid gap-4 md:grid-cols-2">
                            <ActionForm
                              action={confirmPayment}
                              submitLabel={t('confirmReceipt')}
                              variant="primary"
                            >
                              <Hidden values={{ paymentId: p.id, currency: p.currency }} />
                              <TextInput
                                label={t('amountReceived', { currency: p.currency })}
                                name="amount"
                                inputMode="decimal"
                                required
                              />
                            </ActionForm>
                            {p.status === 'released' && (
                              <ActionForm action={disputePayment} submitLabel={t('notReceived')}>
                                <Hidden values={{ paymentId: p.id }} />
                                <TextArea label={t('disputeReason')} name="reason" required />
                              </ActionForm>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                </ul>
                <SlaSection assignmentId={o.assignment_id} canDeduct={false} />
              </section>
            ))}

            {owner && (
              <section aria-labelledby="visibility" className="flex flex-col gap-3">
                <h2 id="visibility" className="text-title font-semibold">
                  {t('visibilityTitle')}
                </h2>
                <p className="text-dense text-ink-muted">
                  {org?.earnings_visible_to_members ? t('visibilityOn') : t('visibilityOff')}
                </p>
                <ActionForm
                  action={setEarningsVisibility}
                  submitLabel={
                    org?.earnings_visible_to_members ? t('hideFromMembers') : t('showToMembers')
                  }
                >
                  <Hidden
                    values={{
                      organizationId: company.organizationId,
                      visible: String(!org?.earnings_visible_to_members),
                    }}
                  />
                </ActionForm>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
