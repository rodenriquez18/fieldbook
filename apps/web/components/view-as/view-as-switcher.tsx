import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Select } from '@/components/design/inputs';
import { switchView } from '@/lib/view-as/actions';
import { VIEW_AS_ROLES, type ViewAsRole } from '@/lib/view-as/roles';

/** Demo only: switch into the demo account of another role (Rod, Dec 15). */
export async function ViewAsSwitcher({ current }: { current: ViewAsRole | null }) {
  const t = await getTranslations('ViewAs');
  return (
    <section
      id="view-as"
      aria-labelledby="view-as-title"
      className="flex flex-col gap-3 rounded-md border border-synthetic bg-synthetic-tint p-4"
    >
      <h2 id="view-as-title" className="text-title font-semibold">
        {t('title')}
      </h2>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      <ActionForm action={switchView} submitLabel={t('switch')} pendingLabel={t('switching')}>
        <Select
          label={t('role')}
          name="role"
          defaultValue={current ?? 'operator'}
          options={VIEW_AS_ROLES.map((r) => ({ value: r.role, label: t(`roles.${r.role}`) }))}
        />
      </ActionForm>
      <p className="text-dense text-ink-muted">{t('back')}</p>
    </section>
  );
}
