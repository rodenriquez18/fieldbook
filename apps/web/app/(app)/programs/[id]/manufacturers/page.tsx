import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, Select, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { requireActiveUser } from '@/lib/auth/session';
import { createAssignment, setRequiredDataUses } from '@/lib/manufacturers/actions';
import { QUAL_TONE, USES } from '@/lib/manufacturers/labels';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

/** Manufacturers of one program (spec: Manufacturer qualification): assign, then qualify. */
export default async function ProgramManufacturersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireActiveUser();
  const designer = canDesign(datafieldRoles(user));
  const t = await getTranslations('Manufacturers');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select('id, code, name, program_type, required_data_uses')
    .eq('id', id)
    .maybeSingle();
  if (!program) notFound();

  const [{ data: quals }, { data: orgs }, { data: version }] = await Promise.all([
    supabase
      .from('program_qualifications')
      .select('id, status, organization_id, organizations ( code, name )')
      .eq('program_id', id),
    supabase
      .from('organizations')
      .select('id, code, name')
      .eq('kind', 'manufacturer')
      .order('code'),
    supabase
      .from('protocol_versions')
      .select('id, version')
      .eq('program_id', id)
      .eq('status', 'published')
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const taken = new Set((quals ?? []).map((q) => q.organization_id));
  const available = (orgs ?? []).filter((o) => !taken.has(o.id));

  return (
    <>
      <PageHeader
        title={t('title', { program: program.code })}
        actions={
          program.program_type !== 'real' ? <SyntheticMarker label={s('synthetic')} /> : undefined
        }
      />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <Link
          prefetch={false}
          href={`/programs/${id}`}
          className="text-dense text-accent underline"
        >
          {t('back')}
        </Link>

        <section aria-labelledby="assigned" className="flex flex-col gap-3">
          <h2 id="assigned" className="text-title font-semibold">
            {t('assigned')}
          </h2>
          {(quals ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('none')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(quals ?? []).map((q) => (
                <li
                  key={q.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <Link
                    prefetch={false}
                    href={`/programs/${id}/manufacturers/${q.organization_id}`}
                    className="text-body text-accent underline"
                  >
                    {q.organizations?.code} · {q.organizations?.name}
                  </Link>
                  <Badge tone={QUAL_TONE[q.status] ?? 'neutral'}>{t(`qstatus.${q.status}`)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        {designer && (
          <section aria-labelledby="uses" className="flex flex-col gap-3">
            <h2 id="uses" className="text-title font-semibold">
              {t('requiredUses')}
            </h2>
            <p className="text-dense text-ink-muted">{t('requiredUsesHelp')}</p>
            <ActionForm action={setRequiredDataUses} submitLabel={t('save')}>
              <Hidden values={{ programId: id }} />
              <div className="flex flex-wrap gap-x-6">
                {USES.map((u) => (
                  <Check
                    key={u}
                    name="uses"
                    value={u}
                    label={t(`use.${u}`)}
                    defaultChecked={program.required_data_uses.includes(u)}
                  />
                ))}
              </div>
            </ActionForm>
          </section>
        )}

        {designer && (
          <section aria-labelledby="assign" className="flex flex-col gap-3">
            <h2 id="assign" className="text-title font-semibold">
              {t('assign')}
            </h2>
            <p className="text-dense text-ink-muted">{t('assignHelp')}</p>
            {!version ? (
              <p className="text-body text-ink-muted">{t('noVersion')}</p>
            ) : (
              <ActionForm
                action={createAssignment}
                submitLabel={t('assignButton')}
                variant="primary"
                reset
              >
                <Hidden values={{ programId: id, versionId: version.id }} />
                <div className="grid gap-3 md:grid-cols-3">
                  <Select
                    label={t('manufacturer')}
                    name="organizationId"
                    options={[
                      { value: '', label: '—' },
                      ...available.map((o) => ({ value: o.id, label: `${o.code} · ${o.name}` })),
                    ]}
                  />
                  <TextInput
                    label={t('contractValue')}
                    name="contract_value"
                    inputMode="decimal"
                    required
                  />
                  <TextInput
                    label={t('currency')}
                    name="currency"
                    defaultValue="USD"
                    maxLength={3}
                  />
                </div>
              </ActionForm>
            )}
          </section>
        )}
      </div>
    </>
  );
}
