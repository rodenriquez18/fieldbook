import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { returnToOwnAccount } from '@/lib/view-as/actions';
import type { ViewAsRole } from '@/lib/view-as/roles';

/** Shown on every screen while a demo view account is signed in. */
export async function ViewAsBar({ role }: { role: ViewAsRole }) {
  const t = await getTranslations('ViewAs');
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-synthetic bg-synthetic-tint px-4 py-2 text-dense print:hidden"
    >
      <span className="font-medium text-synthetic">
        {t('viewing', { role: t(`roles.${role}`) })}
      </span>
      <Link prefetch={false} href="/account#view-as" className="text-accent underline">
        {t('switchLink')}
      </Link>
      <form action={returnToOwnAccount}>
        <button type="submit" className="min-h-11 font-medium text-accent underline">
          {t('backButton')}
        </button>
      </form>
    </div>
  );
}
