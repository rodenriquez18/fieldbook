import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { AcceptAgreement } from './accept';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/** Clickwrap acceptance of an agreement version (spec: Agreements and contracts). */
export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.agreement');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: a } = await supabase
    .from('agreements')
    .select(
      'id, version, currency, rate_per_run_minor, payment_terms, terms_text, organization_id, programs ( code, name, program_type ), agreement_acceptances ( accepted_at )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!a) notFound();
  const synthetic = a.programs?.program_type !== 'real';
  const owner = user.memberships.some(
    (m) => m.organizationId === a.organization_id && m.roles.includes('company_owner'),
  );
  const accepted = a.agreement_acceptances?.accepted_at;
  return (
    <>
      <PageHeader
        title={t('title', { program: a.programs?.code ?? '', version: a.version })}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[720px] flex-col gap-6 px-4 py-6 md:px-8">
        <dl className="grid gap-3">
          <div>
            <dt className="text-dense text-ink-muted">{t('program')}</dt>
            <dd className="text-body">{a.programs?.name}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('rate')}</dt>
            <dd className="text-body tabular-nums">
              {format.number(a.rate_per_run_minor / 100, {
                style: 'currency',
                currency: a.currency,
              })}
              {synthetic && ` · ${t('simulated')}`}
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('terms')}</dt>
            <dd className="text-body">{t(`paymentTerms.${a.payment_terms}`)}</dd>
          </div>
        </dl>
        <p className="rounded-md border border-rule bg-surface p-4 text-body whitespace-pre-line">
          {a.terms_text}
        </p>
        {accepted ? (
          <p role="status" className="text-body text-ok">
            {t('accepted', {
              time: format.dateTime(new Date(accepted), {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            })}
          </p>
        ) : owner ? (
          <AcceptAgreement agreementId={a.id} />
        ) : (
          <p className="text-body text-ink-muted">{t('ownerOnly')}</p>
        )}
      </div>
    </>
  );
}
