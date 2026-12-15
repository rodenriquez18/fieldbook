import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden } from '@/components/design/inputs';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { acknowledgeSop } from '@/lib/manufacturers/actions';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';
import { SopUpload } from './sop-upload';

/**
 * Tenkara SOPs (decision 0006, "Latest SOPs"): the latest version of each SOP, opened as a PDF
 * and acknowledged once read; a new version asks again. Designers and admins publish here.
 */
export default async function SopsPage() {
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  const publisher = canDesign(roles) || roles.includes('admin');
  const t = await getTranslations('Sops');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: sops }, { data: acks }] = await Promise.all([
    supabase
      .from('sops')
      .select('id, code, version, title, summary, effective_on, received_at')
      .not('received_at', 'is', null)
      .order('code')
      .order('version', { ascending: false }),
    supabase.from('sop_acknowledgements').select('sop_id, user_id'),
  ]);
  // Rows come newest version first, so the first row per code is the version in effect.
  const firstByCode = new Map<string, NonNullable<typeof sops>[number]>();
  for (const s of sops ?? []) if (!firstByCode.has(s.code)) firstByCode.set(s.code, s);
  const current = [...firstByCode.values()];
  const mine = new Set((acks ?? []).filter((a) => a.user_id === user.id).map((a) => a.sop_id));
  const count = (id: string) => (acks ?? []).filter((a) => a.sop_id === id).length;

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[960px] flex-col gap-6 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('intro')}</p>
        {current.length === 0 ? (
          <EmptyState>{t('empty')}</EmptyState>
        ) : (
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {current.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-body">
                    <span className="font-mono text-dense">
                      {s.code} v{s.version}
                    </span>{' '}
                    <a href={`/sops/${s.id}`} className="text-accent underline">
                      {s.title}
                    </a>
                  </span>
                  {publisher ? (
                    <Badge tone="neutral">{t('acks', { count: count(s.id) })}</Badge>
                  ) : mine.has(s.id) ? (
                    <Badge tone="ok">{t('acknowledged')}</Badge>
                  ) : (
                    <Badge tone="warn">{t('toRead')}</Badge>
                  )}
                </div>
                <span className="text-dense text-ink-muted">
                  {t('effective', {
                    date: format.dateTime(new Date(`${s.effective_on}T00:00:00`), {
                      dateStyle: 'medium',
                    }),
                  })}
                  {s.summary && ` · ${s.summary}`}
                </span>
                {!mine.has(s.id) && (
                  <ActionForm
                    action={acknowledgeSop}
                    submitLabel={t('acknowledge')}
                    variant="secondary"
                  >
                    <Hidden values={{ sopId: s.id }} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        {publisher && <SopUpload />}
      </div>
    </>
  );
}
