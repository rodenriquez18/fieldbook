import { ClipboardList, Home, ScanLine, UserRound, type LucideIcon } from 'lucide-react';

/** Operator navigation (spec: Operator experience > home screen; design.md section 3). */
export interface NavItem {
  readonly href: string;
  readonly labelKey: 'home' | 'tasks' | 'samples' | 'account';
  readonly icon: LucideIcon;
}

export const OPERATOR_NAV: readonly NavItem[] = [
  { href: '/today', labelKey: 'home', icon: Home },
  { href: '/tasks', labelKey: 'tasks', icon: ClipboardList },
  { href: '/samples', labelKey: 'samples', icon: ScanLine },
  { href: '/account', labelKey: 'account', icon: UserRound },
];
