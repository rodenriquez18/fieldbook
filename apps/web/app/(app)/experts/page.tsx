import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, TextArea, TextInput } from '@/components/design/inputs';
import { requireActiveUser } from '@/lib/auth/session';
import { isDatafieldAdmin } from '@/lib/auth/permissions';
import { saveExpertProfile } from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';

/**
 * Admins record each expert reviewer's qualifications (shown with every approval). Who counts as a
 * qualified expert is a business decision (M0-B); Fieldbook records it as given.
 */
const PROGRAM_TYPES = ['real', 'synthetic', 'internal_test'] as const;

export default async function ExpertsPage() {
  const user = await requireActiveUser();
  if (!isDatafieldAdmin(user)) notFound();
  const t = await getTranslations('Experts');
  const supabase = await createClient();
  const [{ data: roles }, { data: profiles }] = await Promise.all([
    supabase
      .from('membership_roles')
      .select(
        'role, memberships ( user_id, status, organizations ( code ), profiles ( email, full_name ) )',
      )
      .eq('role', 'expert_reviewer'),
    supabase
      .from('expert_profiles')
      .select(
        'user_id, qualifications, fields, degree_or_role, years_experience, conflicts, conflict_organizations, program_types, synthetic',
      ),
  ]);
  const conflictIds = [...new Set((profiles ?? []).flatMap((p) => p.conflict_organizations))];
  const { data: orgs } = conflictIds.length
    ? await supabase.from('organizations').select('id, code').in('id', conflictIds)
    : { data: [] };
  const codeOf = new Map((orgs ?? []).map((o) => [o.id, o.code]));
  const experts = new Map<string, { email: string; name: string; org: string }>();
  for (const r of roles ?? []) {
    const m = r.memberships;
    if (m?.status === 'active' && m.profiles)
      experts.set(m.user_id, {
        email: m.profiles.email,
        name: m.profiles.full_name,
        org: m.organizations?.code ?? '',
      });
  }
  return (
    <>
      <PageHeader title={t('title')} />
      {experts.size === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <div className="flex max-w-[960px] flex-col gap-4 px-4 py-6 md:px-8">
          <p className="text-dense text-ink-muted">{t('intro')}</p>
          {[...experts.entries()].map(([userId, e]) => {
            const p = (profiles ?? []).find((x) => x.user_id === userId);
            return (
              <section
                key={userId}
                className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
              >
                <h2 className="text-body font-semibold">
                  {e.name || e.email}{' '}
                  <span className="font-mono text-dense text-ink-muted">{e.org}</span>
                </h2>
                <ActionForm action={saveExpertProfile} submitLabel={t('save')}>
                  <Hidden values={{ userId }} />
                  <TextArea
                    label={t('qualifications')}
                    name="qualifications"
                    defaultValue={p?.qualifications ?? ''}
                    required
                  />
                  <TextInput label={t('fields')} name="fields" defaultValue={p?.fields ?? ''} />
                  <TextInput
                    label={t('degreeOrRole')}
                    name="degree_or_role"
                    defaultValue={p?.degree_or_role ?? ''}
                  />
                  <TextInput
                    label={t('years')}
                    name="years_experience"
                    inputMode="numeric"
                    defaultValue={p?.years_experience?.toString() ?? ''}
                  />
                  <TextArea
                    label={t('conflicts')}
                    name="conflicts"
                    defaultValue={p?.conflicts ?? ''}
                  />
                  <TextInput
                    label={t('conflictCompanies')}
                    name="conflict_organizations"
                    defaultValue={(p?.conflict_organizations ?? [])
                      .map((id) => codeOf.get(id) ?? '')
                      .join(', ')}
                  />
                  <fieldset className="flex flex-col gap-1">
                    <legend className="text-dense font-semibold text-ink">
                      {t('programTypes')}
                    </legend>
                    {PROGRAM_TYPES.map((type) => (
                      <Check
                        key={type}
                        label={t(`type.${type}`)}
                        name="program_types"
                        value={type}
                        defaultChecked={(p?.program_types ?? PROGRAM_TYPES).includes(type)}
                      />
                    ))}
                  </fieldset>
                  <Check
                    label={t('synthetic')}
                    name="synthetic"
                    defaultChecked={p?.synthetic ?? false}
                  />
                </ActionForm>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
