import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { NavLink } from './nav-link';
import {
  APPROVALS_NAV,
  COMPANY_NAV,
  OPERATOR_NAV,
  PAYMENTS_NAV,
  PEOPLE_NAV,
  STAFF_NAV,
} from './nav-items';
import { CollapsibleRail } from './rail-toggle';
import { OfflineBanner } from './offline-banner';

/**
 * Responsive shell (design.md section 3): phone bottom tab bar; tablet collapsible rail; desktop
 * 240 px sidebar. Navigation items always show text labels.
 */
export async function AppShell({
  children,
  canManagePeople = false,
  staff = false,
  expert = false,
  companyManager = false,
  payments = false,
}: {
  children: ReactNode;
  canManagePeople?: boolean;
  /** Datafield staff (and not also a manufacturer member) get the staff navigation. */
  staff?: boolean;
  /** Expert reviewers see their approvals queue. */
  expert?: boolean;
  /** Manufacturer owners and supervisors keep the company profile up to date. */
  companyManager?: boolean;
  /** Payment approvers, finance and admins work on payments. */
  payments?: boolean;
}) {
  const t = await getTranslations('Shell');
  const base = staff ? STAFF_NAV : OPERATOR_NAV;
  const extra = [
    ...(expert ? [APPROVALS_NAV] : []),
    ...(payments ? [PAYMENTS_NAV] : []),
    ...(canManagePeople ? [PEOPLE_NAV] : []),
    ...(companyManager ? [COMPANY_NAV] : []),
  ];
  const items = [...base.slice(0, 3), ...extra, ...base.slice(3)];
  const nav = items.map((item) => ({ ...item, label: t(`nav.${item.labelKey}`) }));

  return (
    <div className="flex min-h-dvh flex-col">
      <OfflineBanner message={t('offline')} />
      <div className="flex flex-1">
        {/* Tablet rail (768–1279 px) */}
        <nav
          aria-label={t('navLabel')}
          className="hidden border-r border-rule bg-surface md:block lg:hidden print:hidden!"
        >
          <CollapsibleRail collapseLabel={t('collapse')} expandLabel={t('expand')}>
            {nav.map((n) => (
              <NavLink key={n.href} item={n.labelKey} label={n.label} layout="rail" />
            ))}
          </CollapsibleRail>
        </nav>
        {/* Desktop sidebar (1280 px +) */}
        <nav
          aria-label={t('navLabel')}
          className="hidden w-60 shrink-0 flex-col gap-1 border-r border-rule bg-surface p-3 lg:flex print:hidden!"
        >
          <p className="px-3 pt-1 pb-4 text-title font-semibold">Fieldbook</p>
          {nav.map((n) => (
            <NavLink key={n.href} item={n.labelKey} label={n.label} layout="sidebar" />
          ))}
        </nav>
        <main className="min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          {children}
        </main>
      </div>
      {/* Phone bottom tab bar (< 768 px) */}
      <nav
        aria-label={t('navLabel')}
        className="fixed inset-x-0 bottom-0 flex border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] md:hidden print:hidden!"
      >
        {nav.map((n) => (
          <NavLink key={n.href} item={n.labelKey} label={n.label} layout="tab" />
        ))}
      </nav>
    </div>
  );
}
