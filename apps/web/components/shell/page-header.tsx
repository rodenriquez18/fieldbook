import type { ReactNode } from 'react';

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-4 border-b border-rule px-4 py-4 md:px-8">
      <h1 className="text-page font-semibold">{title}</h1>
      {actions}
    </header>
  );
}

/** design.md > empty state: one sentence on what goes here, and what fills it. No illustrations. */
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="max-w-[720px] px-4 py-8 text-body text-ink-muted md:px-8">{children}</p>;
}
