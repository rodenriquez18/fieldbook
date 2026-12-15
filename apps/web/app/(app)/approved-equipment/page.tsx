import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, TextArea, TextInput } from '@/components/design/inputs';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { saveApprovedEquipment } from '@/lib/manufacturers/actions';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

/** The Tenkara-approved equipment list (decision 0006), kept by designers and admins. */
export default async function ApprovedEquipmentPage() {
  const user = await requireActiveUser();
  const roles = datafieldRoles(user);
  if (!canDesign(roles) && !roles.includes('admin')) notFound();
  const t = await getTranslations('Equipment.approvedList');
  const supabase = await createClient();
  const { data: items } = await supabase
    .from('approved_equipment')
    .select('id, name, model, notes, retired_at')
    .order('name');
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[960px] flex-col gap-6 px-4 py-6 md:px-8">
        <p className="text-dense text-ink-muted">{t('intro')}</p>
        {(items ?? []).length === 0 ? (
          <EmptyState>{t('empty')}</EmptyState>
        ) : (
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {(items ?? []).map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-body"
              >
                <span>
                  {a.name}
                  {a.model && <span className="font-mono text-dense"> · {a.model}</span>}
                  {a.notes && <span className="text-dense text-ink-muted"> · {a.notes}</span>}
                </span>
                {a.retired_at ? (
                  <Badge tone="neutral">{t('retired')}</Badge>
                ) : (
                  <ActionForm
                    action={saveApprovedEquipment}
                    submitLabel={t('retire')}
                    variant="tertiary"
                  >
                    <Hidden values={{ approvedId: a.id, retired: 'true' }} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={saveApprovedEquipment} submitLabel={t('add')} reset>
          <div className="grid gap-3 md:grid-cols-2">
            <TextInput label={t('name')} name="name" required maxLength={200} />
            <TextInput label={t('model')} name="model" maxLength={200} />
          </div>
          <TextArea label={t('notes')} name="notes" maxLength={2000} />
        </ActionForm>
      </div>
    </>
  );
}
