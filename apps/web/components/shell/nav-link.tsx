'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { ALL_NAV, type NavItem } from './nav-items';

/** One navigation entry: icon always paired with its text label; active state is not colour-only. */
export function NavLink({
  item,
  label,
  layout,
}: {
  /** Which nav item; the icon is looked up here because components can't cross the server/client boundary. */
  item: NavItem['labelKey'];
  label: string;
  layout: 'tab' | 'rail' | 'sidebar';
}) {
  const pathname = usePathname();
  const entry = ALL_NAV.find((n) => n.labelKey === item);
  if (!entry) throw new Error(`unknown nav item: ${item}`);
  const { href, icon: Icon } = entry;
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      prefetch={false}
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center text-ink-muted transition-colors hover:text-ink',
        active && 'font-medium text-ink',
        layout === 'tab' &&
          'min-h-14 flex-1 flex-col justify-center gap-0.5 border-t-2 border-transparent text-caption',
        layout === 'tab' && active && 'border-accent',
        layout !== 'tab' &&
          'min-h-11 gap-3 rounded-sm border-l-2 border-transparent px-3 text-dense',
        layout !== 'tab' && active && 'border-accent bg-accent-tint',
        layout === 'rail' &&
          'group-data-[collapsed=true]/rail:justify-center group-data-[collapsed=true]/rail:px-0',
      )}
    >
      <Icon aria-hidden className={layout === 'tab' ? 'size-6' : 'size-5'} strokeWidth={1.5} />
      <span className={cn(layout === 'rail' && 'group-data-[collapsed=true]/rail:sr-only')}>
        {label}
      </span>
    </Link>
  );
}
