import 'server-only';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { supabasePublicEnv } from './env';

/**
 * Service-role client: bypasses RLS. Used ONLY after the signed-in user's own request has been
 * authorised by the database (e.g. create_invite), for things the user's session can't do itself,
 * such as asking Supabase Auth to send an invite email. Never import this from client code.
 */
export function createAdminClient() {
  const { url } = supabasePublicEnv();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY must be set on the server to send invites');
  return createSupabaseClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
