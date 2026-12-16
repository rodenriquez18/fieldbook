import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import type { Task } from '@/lib/work/tasks';

/** design.md > lists: one row per task, what's needed and its due date; whole row is the target. */
export async function TaskList({ tasks }: { tasks: readonly Task[] }) {
  const t = await getTranslations('Work.tasks');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  if (tasks.length === 0) return <p className="text-body text-ink-muted">{t('none')}</p>;
  return (
    <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
      {tasks.map((task) => (
        <li key={`${task.kind}:${task.href}:${'day' in task ? task.day : ''}`}>
          <Link
            prefetch={false}
            href={task.href}
            className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-surface-sunken"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-body text-ink">
                {task.kind === 'checklist'
                  ? task.title
                  : task.kind === 'observation'
                    ? t('observation', { sample: task.sample, day: task.day })
                    : task.kind === 'label_sample'
                      ? t('label_sample', { sample: task.sample })
                      : task.kind === 'accept_agreement'
                        ? t('accept_agreement', { program: task.program })
                        : t(task.kind, {
                            run: task.run,
                            program: 'program' in task ? task.program : '',
                          })}
              </span>
              {task.kind === 'observation' && (
                <span className="text-dense text-ink-muted">
                  {t(task.status === 'due' ? 'dueBy' : 'lateBy', {
                    time: format.dateTime(new Date(task.dueBy), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
                </span>
              )}
              {task.kind === 'checklist' && task.dueDate && (
                <span className="text-dense text-ink-muted">
                  {t('dueOn', {
                    date: format.dateTime(new Date(task.dueDate), { dateStyle: 'medium' }),
                  })}
                </span>
              )}
              {(task.kind === 'correction' || task.kind === 'supervisor_returned') && task.note && (
                <span className="text-dense text-ink-muted">{task.note}</span>
              )}
            </div>
            {((task.kind === 'observation' && task.status === 'overdue') ||
              (task.kind === 'checklist' && task.overdue)) && (
              <Badge tone="warn">{t('overdue')}</Badge>
            )}
            {task.synthetic && <SyntheticMarker label={s('synthetic')} />}
            <ChevronRight
              aria-hidden
              className="size-5 shrink-0 text-ink-faint"
              strokeWidth={1.5}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
