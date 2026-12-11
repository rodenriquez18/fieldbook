import { ClipboardList, Home, ScanLine, UserRound, Users, type LucideIcon } from 'lucide-react';

/** Operator navigation (spec: Operator experience > home screen; design.md section 3). */
export interface NavItem {
  readonly href: string;
  readonly labelKey: 'home' | 'tasks' | 'samples' | 'people' | 'account';
  readonly icon: LucideIcon;
}

export const OPERATOR_NAV: readonly NavItem[] = [
  { href: '/today', labelKey: 'home', icon: Home },
  { href: '/tasks', labelKey: 'tasks', icon: ClipboardList },
  { href: '/samples', labelKey: 'samples', icon: ScanLine },
  { href: '/account', labelKey: 'account', icon: UserRound },
];

/** Shown to company owners and Datafield admins, before Account. */
export const PEOPLE_NAV: NavItem = { href: '/people', labelKey: 'people', icon: Users };

export const ALL_NAV: readonly NavItem[] = [...OPERATOR_NAV, PEOPLE_NAV];
