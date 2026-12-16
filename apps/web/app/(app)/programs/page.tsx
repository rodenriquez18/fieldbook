import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ActionForm } from '@/components/design/action-form';
import { Select, TextInput } from '@/components/design/inputs';
import { requireActiveUser } from '@/lib/auth/session';
import { createProgram } from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

export default async function ProgramsPage() {
  const user = await requireActiveUser();
  const designer = canDesign(datafieldRoles(user));
  const d = await getTranslations('Design');
  const t = await getTranslations('Work.programs');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const [{ data: programs }, { data: templates }] = await Promise.all([
    supabase.from('programs').select('id, code, name, program_type, status').order('code'),
    supabase.from('program_templates').select('id, name').order('created_at', { ascending: false }),
  ]);
  const newProgram = designer ? (
    <section className="flex max-w-[960px] flex-col gap-3 px-4 pb-8 md:px-8">
      <h2 className="text-title font-semibold">{d('newProgram')}</h2>
      <ActionForm
        action={createProgram}
        submitLabel={d('create')}
        variant="primary"
        goTo="/programs/:id/design"
      >
        <div className="grid gap-3 md:grid-cols-3">
          <TextInput label={d('programName')} name="name" required />
          <Select
            label={d('programType')}
            name="type"
            defaultValue="real"
            options={(['real', 'synthetic', 'internal_test', 'draft'] as const).map((x) => ({
              value: x,
              label: t(`types.${x}`),
            }))}
            help={d('programTypeHelp')}
          />
          <Select
            label={d('fromTemplate')}
            name="template"
            options={[
              { value: '', label: d('noTemplate') },
              ...(templates ?? []).map((x) => ({ value: x.id, label: x.name })),
            ]}
          />
        </div>
      </ActionForm>
    </section>
  ) : null;
  return (
    <>
      <PageHeader title={t('title')} />
      {(programs ?? []).length === 0 ? (
        <>
          <EmptyState>{t('empty')}</EmptyState>
          {newProgram}
        </>
      ) : (
        <div className="max-w-[960px] px-4 py-6 md:px-8">
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(programs ?? []).map((p) => (
              <li key={p.id}>
                <Link
                  prefetch={false}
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
      {(programs ?? []).length > 0 && newProgram}
    </>
  );
}
