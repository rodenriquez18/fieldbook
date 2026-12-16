import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

/**
 * The signed-in person's active memberships, loaded once per request and shared by the access check
 * (lib/auth/session.ts) and the display time zone (i18n/request.ts). RLS limits rows to their own.
 */
export const activeMemberships = cache(async (userId: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('memberships')
    .select(
      'id, status, organizations ( id, code, name, kind, time_zone ), membership_roles ( role )',
    )
    .eq('user_id', userId)
    .eq('status', 'active');
  return data ?? [];
});
