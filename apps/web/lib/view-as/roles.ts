/**
 * Demo-only role viewer (Rod, Dec 15): ready-made synthetic accounts, one per role, that a Tenkara
 * admin can switch into on the demo site to see the app exactly as that role does.
 */
export const VIEW_AS_ROLES = [
  { role: 'operator', org: 'manufacturer' },
  { role: 'supervisor', org: 'manufacturer' },
  { role: 'company_owner', org: 'manufacturer' },
  { role: 'program_designer', org: 'datafield' },
  { role: 'data_reviewer', org: 'datafield' },
  { role: 'expert_reviewer', org: 'datafield' },
  { role: 'payment_approver', org: 'datafield' },
  { role: 'finance', org: 'datafield' },
] as const;

export type ViewAsRole = (typeof VIEW_AS_ROLES)[number]['role'];

/** Reserved example.test addresses: they receive no mail. */
export const VIEW_AS_DOMAIN = 'demo.fieldbook.example.test';

export function viewAsEmail(role: ViewAsRole): string {
  return `view-as-${role.replaceAll('_', '-')}@${VIEW_AS_DOMAIN}`;
}

/** The role a view-as account stands for, from its address (display only; never for access). */
export function viewAsRoleOf(email: string): ViewAsRole | null {
  const found = VIEW_AS_ROLES.find((r) => viewAsEmail(r.role) === email.toLowerCase());
  return found ? found.role : null;
}

/** Only where every record is synthetic: demo, and local for tests. Unset never counts. */
export function viewAsEnvironment(appEnv: string | undefined): boolean {
  return appEnv === 'demo' || appEnv === 'local';
}

/**
 * Whether the switch may happen here. The demo site must also hold no real program (in case APP_ENV
 * were ever set wrongly); local development holds test copies marked real, so it isn't asked.
 */
export function viewAsAllowed(appEnv: string | undefined, realPrograms: number): boolean {
  if (appEnv === 'local') return true;
  return appEnv === 'demo' && realPrograms === 0;
}
