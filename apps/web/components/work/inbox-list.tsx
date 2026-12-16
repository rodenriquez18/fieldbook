import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

export type InboxItem = {
  id: string;
  kind: string;
  program_code: string | null;
  ref: string | null;
  link: string;
  created_at: string;
  unread: boolean;
};

/** Notifications for a manufacturer (decision 0006): codes and a link, newest first. */
export async function InboxList({ items }: { items: readonly InboxItem[] }) {
  const t = await getTranslations('Inbox');
  const format = await getFormatter();
  return (
    <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
      {items.map((i) => (
        <li key={i.id}>
          <Link
            prefetch={false}
            href={i.link}
            className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2 hover:bg-surface-sunken"
          >
            <span className="flex items-center gap-2 text-body">
              {i.unread && <span aria-label={t('new')} className="size-2 rounded-full bg-accent" />}
              <span className={i.unread ? 'font-semibold' : ''}>
                {t(`kind.${i.kind}`, { ref: i.ref ?? '' })}
              </span>
              {i.program_code && (
                <span className="font-mono text-dense text-ink-muted">{i.program_code}</span>
              )}
            </span>
            <span className="text-dense text-ink-muted">
              {format.dateTime(new Date(i.created_at), { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
