'use server';

import { revalidatePath } from 'next/cache';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/** Mark every notification read for the signed-in person. */
export async function markInboxRead(): Promise<ActionResult> {
  await requireActiveUser();
  const { error } = await (await createClient()).rpc('mark_inbox_read', {});
  if (error) return { ok: false, message: error.message };
  revalidatePath('/today');
  revalidatePath('/inbox');
  return { ok: true, data: undefined };
}
