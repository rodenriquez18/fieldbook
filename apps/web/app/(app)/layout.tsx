import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { requireActiveUser } from '@/lib/auth/session';

/** Every app page checks the signed-in user and their active membership on each request. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireActiveUser();
  return <AppShell>{children}</AppShell>;
}
