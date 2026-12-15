import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isStaff } from '@/lib/work/tasks';
import { CompanyDocumentUpload } from './company-document-upload';

const TONE = { expired: 'bad', expiring: 'warn', valid: 'ok', no_expiry: 'neutral' } as const;

/**
 * Compliance hub (decision 0006): a manufacturer's registrations, permits, certificates and
 * insurance with their expiry. The company's owner and supervisors add documents; everyone in the
 * company and Tenkara staff (with ?org=) can read them. Renewals replace older documents of the
 * same title, which stay in the history.
 */
export default async function CompliancePage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string }>;
}) {
  const user = await requireActiveUser();
  const { org: orgParam } = await searchParams;
  const own = user.memberships.find((m) => m.organizationKind === 'manufacturer');
  const org = isStaff(user) && orgParam ? orgParam : own?.organizationId;
  if (!org) notFound();
  const manager = user.memberships.some(
    (m) =>
      m.organizationId === org &&
      (m.roles.includes('company_owner') || m.roles.includes('supervisor')),
  );
  const t = await getTranslations('Compliance');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: company }, { data: docs }, { data: status }] = await Promise.all([
    supabase.from('organizations').select('code, name').eq('id', org).maybeSingle(),
    supabase
      .from('company_documents')
      .select('id, kind, title, reference, issuer, jurisdiction, issued_on, expires_on, created_at')
      .eq('organization_id', org)
      .not('received_at', 'is', null)
      .order('created_at', { ascending: false }),
    supabase.rpc('company_document_status', { p_org: org }),
  ]);
  if (!company) notFound();
  const statusOf = new Map((status ?? []).map((s) => [s.document_id, s]));
  const current = (docs ?? []).filter((d) => !statusOf.get(d.id)?.superseded);
  const history = (docs ?? []).filter((d) => statusOf.get(d.id)?.superseded);
  const date = (d: string) => format.dateTime(new Date(`${d}T00:00:00`), { dateStyle: 'medium' });

  const row = (d: (typeof current)[number]) => {
    const s = statusOf.get(d.id);
    const st = (s?.status ?? 'no_expiry') as keyof typeof TONE;
    return (
      <li key={d.id} className="flex flex-col gap-1 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-body">
            <Badge tone="neutral">{t(`kind.${d.kind}`)}</Badge>{' '}
            <a href={`/company-documents/${d.id}`} className="text-accent underline">
              {d.title}
            </a>
          </span>
          <Badge tone={TONE[st]}>
            {t(`status.${st}`, {
              date: d.expires_on ? date(d.expires_on) : '',
              days: s?.days_left ?? 0,
            })}
          </Badge>
        </div>
        <span className="text-dense text-ink-muted">
          {[
            d.reference,
            d.issuer,
            d.jurisdiction,
            d.issued_on && t('issued', { date: date(d.issued_on) }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </li>
    );
  };

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-body text-ink-muted">
          {company.name} · {t('intro')}
        </p>
        <section aria-labelledby="documents" className="flex flex-col gap-3">
          <h2 id="documents" className="text-title font-semibold">
            {t('documents')}
          </h2>
          {current.length === 0 ? (
            <p className="text-body text-ink-muted">{t('none')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {current.map(row)}
            </ul>
          )}
          {manager && <CompanyDocumentUpload organizationId={org} />}
        </section>
        {history.length > 0 && (
          <section aria-labelledby="history" className="flex flex-col gap-3">
            <h2 id="history" className="text-title font-semibold">
              {t('history')}
            </h2>
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {history.map(row)}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
