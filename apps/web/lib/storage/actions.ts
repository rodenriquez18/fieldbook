'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Storage and retention (spec: Storage and retention). Both actions are admin-only database
 * functions called as the signed-in user; the database checks the role and two-step sign-in.
 */
const uuid = z.string().uuid();
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

/** Empty days means never archive (the default). */
export async function setRetentionPolicy(fd: FormData): Promise<ActionResult<null>> {
  await requireActiveUser();
  const programId = text(fd, 'programId');
  const raw = text(fd, 'days');
  const days = raw === '' ? null : z.coerce.number().int().min(1).max(36500).safeParse(raw);
  if (!uuid.safeParse(programId).success || (days !== null && !days.success))
    return {
      ok: false,
      message: 'Enter a whole number of days between 1 and 36500, or leave it empty for never.',
    };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_retention_policy', {
    p_program: programId,
    // The generated type marks it required; null means "never archive".
    p_archive_after_days: (days === null ? null : days.data) as number,
  });
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/storage/${programId}`);
  return { ok: true, data: null };
}

export async function closeProgram(fd: FormData): Promise<ActionResult<null>> {
  await requireActiveUser();
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success)
    return { ok: false, message: 'Some values are not valid.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('close_program', { p_program: programId });
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/storage/${programId}`);
  revalidatePath(`/programs/${programId}`);
  return { ok: true, data: null };
}
