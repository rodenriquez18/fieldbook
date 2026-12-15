import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { InboxList } from '@/components/work/inbox-list';
import { requireActiveUser } from '@/lib/auth/session';
import { loadInbox } from '@/lib/work/inbox';
import { markInboxRead } from '@/lib/work/inbox-actions';
import { isManufacturer } from '@/lib/work/tasks';

/** Every notification for the signed-in person's company (decision 0006). */
export default async function InboxPage() {
  const user = await requireActiveUser();
  if (!isManufacturer(user)) notFound();
  const t = await getTranslations('Inbox');
  const items = await loadInbox(user.id, 200);
  return (
    <>
      <PageHeader title={t('title')} />
      {items.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <div className="flex max-w-[960px] flex-col gap-4 px-4 py-6 md:px-8">
          {items.some((i) => i.unread) && (
            <ActionForm action={markInboxRead} submitLabel={t('markRead')} variant="secondary" />
          )}
          <InboxList items={items} />
        </div>
      )}
    </>
  );
}
