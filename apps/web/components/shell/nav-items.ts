import {
  BadgeCheck,
  Banknote,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FlaskConical,
  Home,
  ScanLine,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';

/** Navigation (spec: Operator experience > home screen; design.md section 3). */
export interface NavItem {
  readonly href: string;
  readonly labelKey:
    | 'home'
    | 'tasks'
    | 'samples'
    | 'people'
    | 'account'
    | 'programs'
    | 'review'
    | 'approvals'
    | 'company'
    | 'payments';
  readonly icon: LucideIcon;
}

export const OPERATOR_NAV: readonly NavItem[] = [
  { href: '/today', labelKey: 'home', icon: Home },
  { href: '/tasks', labelKey: 'tasks', icon: ClipboardList },
  { href: '/samples', labelKey: 'samples', icon: ScanLine },
  { href: '/account', labelKey: 'account', icon: UserRound },
];

/** Datafield staff: programs and the review queue instead of tasks and samples. */
export const STAFF_NAV: readonly NavItem[] = [
  { href: '/today', labelKey: 'home', icon: Home },
  { href: '/programs', labelKey: 'programs', icon: FlaskConical },
  { href: '/review', labelKey: 'review', icon: ClipboardCheck },
  { href: '/account', labelKey: 'account', icon: UserRound },
];

/** Shown to expert reviewers (Datafield or expert partners), before Account. */
export const APPROVALS_NAV: NavItem = {
  href: '/approvals',
  labelKey: 'approvals',
  icon: BadgeCheck,
};

/** Shown to payment approvers, finance and Datafield admins (spec: Payments). */
export const PAYMENTS_NAV: NavItem = { href: '/payments', labelKey: 'payments', icon: Banknote };

/** Shown to company owners and Datafield admins, before Account. */
export const PEOPLE_NAV: NavItem = { href: '/people', labelKey: 'people', icon: Users };

/** Shown to manufacturer company owners and supervisors: capability profile, equipment, device check. */
export const COMPANY_NAV: NavItem = { href: '/company', labelKey: 'company', icon: Factory };

export const ALL_NAV: readonly NavItem[] = [
  ...OPERATOR_NAV,
  ...STAFF_NAV.slice(1, 3),
  APPROVALS_NAV,
  PAYMENTS_NAV,
  PEOPLE_NAV,
  COMPANY_NAV,
];
