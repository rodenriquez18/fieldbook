import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea } from '@/components/design/inputs';
import { SlaSection } from '@/components/payments/sla-section';
import { ReleaseForm } from '@/components/payments/document-upload';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import {
  approvePayment,
  resolveReconciliation,
  reversePayment,
  secondApprovePayment,
} from '@/lib/payments/actions';
import { formatMoney, PAYMENT_TONE } from '@/lib/payments/money';
import { createClient } from '@/lib/supabase/server';
import { datafieldRoles } from '@/lib/work/staff';

/** One assignment's money: approve, second approval, release with proof, reversals, reconciliation. */
export default async function AssignmentPaymentsPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await params;
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  if (!roles.some((r) => ['payment_approver', 'finance', 'admin'].includes(r))) notFound();
  const approver = roles.includes('payment_approver');
  const finance = roles.includes('finance');
  const t = await getTranslations('Payments');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: overview }, { data: payments }, { data: documents }, { data: items }] =
    await Promise.all([
      supabase.rpc('payment_overview', { p_assignment: assignmentId }),
      supabase
        .from('payments')
        .select(
          'id, amount_minor, currency, status, created_at, approved_by, invoice_document_id, second_approved_by, bank_reference, released_at, confirmed_amount_minor, dispute_reason',
        )
        .eq('assignment_id', assignmentId)
        .order('created_at'),
      supabase
        .from('payment_documents')
        .select('id, kind, file_name, received_at, voided_at, payment_id')
        .eq('assignment_id', assignmentId)
        .order('created_at'),
      supabase
        .from('reconciliation_items')
        .select('id, kind, amount_minor, currency, detail, status, resolution_note')
        .eq('assignment_id', assignmentId)
        .order('created_at'),
    ]);
  const o = overview?.[0];
  if (!o) notFound();
  const when = (d: string) =>
    format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });
  const invoices = (documents ?? []).filter(
    (d) => d.kind === 'invoice' && d.received_at && !d.voided_at,
  );
  const unusedInvoice = invoices.some(
    (d) => !(payments ?? []).some((p) => p.invoice_document_id === d.id),
  );

  return (
    <>
      <PageHeader
        title={t('assignmentTitle', { org: o.organization_code, program: o.program_code })}
      />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <dt className="text-dense text-ink-muted">{t('payable')}</dt>
            <dd className="text-body tabular-nums">{formatMoney(o.payable_minor, o.currency)}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('paid')}</dt>
            <dd className="text-body tabular-nums">{formatMoney(o.paid_minor, o.currency)}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('outstandingLabel')}</dt>
            <dd className="text-body tabular-nums">
              {formatMoney(o.outstanding_minor, o.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('invoiceLabel')}</dt>
            <dd className="text-body">
              {o.invoice_required
                ? unusedInvoice
                  ? t('invoiceReady')
                  : t('invoiceWaiting')
                : t('invoiceNotRequired')}
            </dd>
          </div>
        </dl>

        <SlaSection assignmentId={assignmentId} canDeduct={approver} />

        {approver && o.outstanding_minor > 0 && (
          <section aria-labelledby="approve" className="flex flex-col gap-3">
            <h2 id="approve" className="text-title font-semibold">
              {t('approveTitle')}
            </h2>
            <p className="text-dense text-ink-muted">
              {t('approveHelp', { amount: formatMoney(o.outstanding_minor, o.currency) })}
            </p>
            {/* One key per page view: a double click or a retry can never create a second payment (QA-016). */}
            <ActionForm action={approvePayment} submitLabel={t('approve')} variant="primary">
              <Hidden values={{ assignmentId, idempotencyKey: randomUUID() }} />
            </ActionForm>
          </section>
        )}

        <section aria-labelledby="payments" className="flex flex-col gap-3">
          <h2 id="payments" className="text-title font-semibold">
            {t('paymentsTitle')}
          </h2>
          {(payments ?? []).length === 0 && (
            <p className="text-body text-ink-muted">{t('noPayments')}</p>
          )}
          <ul className="flex flex-col gap-3">
            {(payments ?? []).map((p) => (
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
                <span className="text-dense text-ink-muted">
                  {t('approvedAt', { time: when(p.created_at) })}
                  {p.bank_reference && ` · ${t('referenceShown', { reference: p.bank_reference })}`}
                  {p.confirmed_amount_minor !== null &&
                    ` · ${t('confirmedAmount', { amount: formatMoney(p.confirmed_amount_minor, p.currency) })}`}
                </span>
                {p.dispute_reason && <p className="text-dense text-bad">{p.dispute_reason}</p>}
                {approver &&
                  p.status === 'awaiting_second_approval' &&
                  p.approved_by !== user.id && (
                    <ActionForm
                      action={secondApprovePayment}
                      submitLabel={t('secondApprove')}
                      variant="primary"
                    >
                      <Hidden values={{ paymentId: p.id, assignmentId }} />
                    </ActionForm>
                  )}
                {finance && p.status === 'approved' && (
                  <ReleaseForm paymentId={p.id} assignmentId={assignmentId} />
                )}
                {finance && (p.status === 'released' || p.status === 'disputed') && (
                  <ActionForm action={reversePayment} submitLabel={t('reverse')}>
                    <Hidden values={{ paymentId: p.id, assignmentId }} />
                    <TextArea label={t('reverseReason')} name="reason" required />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </section>

        {invoices.length > 0 && (
          <section aria-labelledby="invoices" className="flex flex-col gap-2">
            <h2 id="invoices" className="text-title font-semibold">
              {t('invoicesTitle')}
            </h2>
            <ul className="text-dense">
              {invoices.map((d) => (
                <li key={d.id}>
                  {d.file_name} · {when(d.received_at ?? '')}
                </li>
              ))}
            </ul>
          </section>
        )}

        {(items ?? []).length > 0 && (
          <section aria-labelledby="reconciliation" className="flex flex-col gap-3">
            <h2 id="reconciliation" className="text-title font-semibold">
              {t('reconciliationTitle')}
            </h2>
            <ul className="flex flex-col gap-3">
              {(items ?? []).map((i) => (
                <li
                  key={i.id}
                  className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body">
                      {t(`itemKind.${i.kind}`)} · {formatMoney(i.amount_minor, i.currency)}
                    </span>
                    <Badge tone={i.status === 'open' ? 'bad' : 'neutral'}>
                      {t(`itemStatus.${i.status}`)}
                    </Badge>
                  </span>
                  <span className="text-dense text-ink-muted">{i.resolution_note || i.detail}</span>
                  {i.status === 'open' && (finance || roles.includes('admin')) && (
                    <ActionForm action={resolveReconciliation} submitLabel={t('resolve')}>
                      <Hidden values={{ itemId: i.id, assignmentId }} />
                      <Select
                        label={t('resolution')}
                        name="status"
                        options={(['offset', 'repayment_requested', 'resolved'] as const).map(
                          (s) => ({
                            value: s,
                            label: t(`itemStatus.${s}`),
                          }),
                        )}
                      />
                      <TextArea label={t('resolutionNote')} name="note" required />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
