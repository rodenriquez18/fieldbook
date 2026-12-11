import { getTranslations } from 'next-intl/server';
import { EmptyState, PageHeader } from '@/components/shell/page-header';
import { TaskList } from '@/components/work/task-list';
import { requireActiveUser } from '@/lib/auth/session';
import { isManufacturer, loadTasks } from '@/lib/work/tasks';

export default async function TasksPage() {
  const user = await requireActiveUser();
  const t = await getTranslations('Shell.pages.tasks');
  if (!isManufacturer(user)) {
    return (
      <>
        <PageHeader title={t('title')} />
        <EmptyState>{t('empty')}</EmptyState>
      </>
    );
  }
  const { tasks } = await loadTasks(user);
  return (
    <>
      <PageHeader title={t('title')} />
      <div className="max-w-[960px] px-4 py-6 md:px-8">
        <TaskList tasks={tasks} />
      </div>
    </>
  );
}
