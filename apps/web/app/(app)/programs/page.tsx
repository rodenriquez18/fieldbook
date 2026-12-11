import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

export default async function ProgramsPage() {
  await requireActiveUser();
  const t = await getTranslations('Work.programs');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: programs } = await supabase
    .from('programs')
    .select('id, code, name, program_type, status')
    .order('code');
  return (
    <>
      <PageHeader title={t('title')} />
      {(programs ?? []).length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(programs ?? []).map((p) => (
              <li key={p.id}>
                <Link
                  href={`/programs/${p.id}`}
                  className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-surface-sunken"
                >
                  <span className="flex flex-col">
                    <span className="text-body">
                      <span className="font-mono">{p.code}</span> · {p.name}
                    </span>
                    <span className="text-dense text-ink-muted">
                      {t(`types.${p.program_type}`)}
                    </span>
                  </span>
                  {p.program_type === 'synthetic' && <SyntheticMarker label={s('synthetic')} />}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
