import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/** Designs waiting for an expert's approval (spec: Program types and expert approval; QA-031). */
export default async function ApprovalsPage() {
  const user = await requireActiveUser();
  const t = await getTranslations('Approvals');
  const supabase = await createClient();
  const { data: versions } = await supabase
    .from('protocol_versions')
    .select(
      'id, version, status, programs ( code, name, program_type ), expert_approvals ( expert_id )',
    )
    .eq('status', 'draft')
    .order('created_at');
  const waiting = (versions ?? []).filter((v) => v.programs?.program_type === 'real');
  return (
    <>
      <PageHeader title={t('title')} />
      {waiting.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {waiting.map((v) => (
              <li key={v.id}>
                <Link
                  prefetch={false}
                  href={`/approvals/${v.id}`}
                  className="flex min-h-14 items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
                >
                  <span className="text-body">
                    <span className="font-mono">{v.programs?.code}</span> · {v.programs?.name} ·{' '}
                    {t('version', { version: v.version })}
                  </span>
                  {v.expert_approvals.some((a) => a.expert_id === user.id) ? (
                    <Badge tone="ok">{t('approvedByYou')}</Badge>
                  ) : (
                    <Badge tone="info">{t('waiting')}</Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
