import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { canManagePeople } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import { isManufacturer, isStaff } from '@/lib/work/tasks';

/** Every app page checks the signed-in user and their active membership on each request. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireActiveUser();
  return (
    <AppShell
      canManagePeople={canManagePeople(user)}
      staff={isStaff(user) && !isManufacturer(user)}
    >
      {children}
    </AppShell>
  );
}
