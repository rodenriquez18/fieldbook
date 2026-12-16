import { Suspense, type ReactNode } from 'react';
import { NavigationProgress } from '@/components/shell/navigation-progress';
import { AppShell } from '@/components/shell/app-shell';
import { UnsentWork } from '@/components/work/unsent-work';
import { canManagePeople, managedCompanies } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import { isExpertPartner, isManufacturer, isStaff } from '@/lib/work/tasks';
import { ViewAsBar } from '@/components/view-as/view-as-bar';
import { viewAsEnvironment, viewAsRoleOf } from '@/lib/view-as/roles';

/** Every app page checks the signed-in user and their active membership on each request. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireActiveUser();
  const demoRole = viewAsEnvironment(process.env.APP_ENV) ? viewAsRoleOf(user.email) : null;
  return (
    <AppShell
      canManagePeople={canManagePeople(user)}
      staff={(isStaff(user) || isExpertPartner(user)) && !isManufacturer(user)}
      expert={user.memberships.some((m) => m.roles.includes('expert_reviewer'))}
      companyManager={managedCompanies(user).length > 0}
      payments={user.memberships.some(
        (m) =>
          m.organizationKind === 'datafield' &&
          m.roles.some((r) => ['payment_approver', 'finance', 'admin'].includes(r)),
      )}
    >
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      {demoRole && <ViewAsBar role={demoRole} />}
      {isManufacturer(user) && <UnsentWork userId={user.id} />}
      {children}
    </AppShell>
  );
}
