import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { AcceptAgreement } from './accept';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextArea } from '@/components/design/inputs';
import { declineAgreement } from '@/lib/manufacturers/actions';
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
      'id, version, currency, rate_per_run_minor, payment_terms, terms_text, terms_sha256, permitted_uses, withdrawn_at, program_id, organization_id, programs ( code, name, program_type ), agreement_acceptances ( accepted_at, full_name, job_title ), agreement_declines ( reason, declined_at )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!a) notFound();
  const synthetic = a.programs?.program_type !== 'real';
  const owner = user.memberships.some(
    (m) => m.organizationId === a.organization_id && m.roles.includes('company_owner'),
  );
  const acceptance = a.agreement_acceptances;
  const accepted = acceptance?.accepted_at;
  // Every version for this program and company (amendments are new versions).
  const { data: versions } = await supabase
    .from('agreements')
    .select('id, version, withdrawn_at, agreement_acceptances ( accepted_at )')
    .eq('program_id', a.program_id)
    .eq('organization_id', a.organization_id)
    .order('version');
  const all = versions ?? [];
  const newer = all.some((v) => v.version > a.version && !v.withdrawn_at);
  const isAmendment = all.some((v) => v.version < a.version && v.agreement_acceptances);
  const uses = [
    'ai_training',
    'evaluation',
    'redistribution',
    'publication',
    'sublicensing',
  ] as const;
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
        <section aria-labelledby="uses" className="flex flex-col gap-2">
          <h2 id="uses" className="text-dense font-medium text-ink">
            {t('permittedUses')}
          </h2>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {uses.map((u) => (
              <li key={u} className="flex items-center justify-between px-4 py-2 text-body">
                <span>{t(`use.${u}`)}</span>
                <span className={a.permitted_uses.includes(u) ? 'text-ok' : 'text-ink-muted'}>
                  {a.permitted_uses.includes(u) ? t('allowed') : t('notAllowed')}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <p className="rounded-md border border-rule bg-surface p-4 text-body whitespace-pre-line">
          {a.terms_text}
        </p>
        <div className="flex flex-col gap-1">
          <span className="text-dense text-ink-muted">{t('fingerprint')}</span>
          <code className="font-mono text-dense break-all">{a.terms_sha256}</code>
        </div>
        {accepted ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-body text-ok">
              {acceptance?.full_name
                ? t('acceptedBy', {
                    name: acceptance.full_name,
                    title: acceptance.job_title ?? '',
                    time: format.dateTime(new Date(accepted), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })
                : t('accepted', {
                    time: format.dateTime(new Date(accepted), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
            </p>
            <a className="text-dense text-accent underline" href={`/agreements/${a.id}/pdf`}>
              {t('downloadPdf')}
            </a>
          </div>
        ) : a.agreement_declines ? (
          <p role="status" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
            {t('declined', {
              time: format.dateTime(new Date(a.agreement_declines.declined_at), {
                dateStyle: 'medium',
              }),
              reason: a.agreement_declines.reason,
            })}
          </p>
        ) : a.withdrawn_at ? (
          <p className="text-body text-ink-muted">{t('withdrawn')}</p>
        ) : newer ? (
          <p className="text-body text-ink-muted">{t('newer')}</p>
        ) : owner ? (
          <div className="flex flex-col gap-4">
            {isAmendment && (
              <p role="note" className="rounded-md border border-warn bg-warn-tint p-4 text-body">
                {t('pending')}
              </p>
            )}
            <AcceptAgreement agreementId={a.id} termsSha256={a.terms_sha256 ?? ''} />
            <details className="rounded-md border border-rule bg-surface p-4">
              <summary className="min-h-11 cursor-pointer text-body font-medium">
                {t('decline')}
              </summary>
              <ActionForm
                action={declineAgreement}
                submitLabel={t('declineSubmit')}
                variant="secondary"
              >
                <Hidden values={{ agreementId: a.id }} />
                <p className="text-dense text-ink-muted">{t('declineHelp')}</p>
                <TextArea label={t('declineReason')} name="reason" required maxLength={2000} />
              </ActionForm>
            </details>
          </div>
        ) : (
          <p className="text-body text-ink-muted">{t('ownerOnly')}</p>
        )}
        {all.length > 1 && (
          <nav aria-label={t('versions')} className="flex flex-wrap gap-3 text-dense">
            {all.map((v) => (
              <Link
                prefetch={false}
                key={v.id}
                href={`/agreements/${v.id}`}
                aria-current={v.id === a.id ? 'page' : undefined}
                className={v.id === a.id ? 'font-semibold text-ink' : 'text-accent underline'}
              >
                {t('version', { version: v.version })}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}
