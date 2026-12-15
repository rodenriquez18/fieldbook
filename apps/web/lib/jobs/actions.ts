'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Retry a dead job (spec: Architecture and background jobs: "manual retry button in the admin
 * view"). The database checks the caller is a Datafield admin with two-step sign-in and audits it.
 */
export async function retryJob(fd: FormData): Promise<ActionResult<boolean>> {
  await requireActiveUser();
  const id = z
    .string()
    .uuid()
    .safeParse(String(fd.get('jobId') ?? ''));
  if (!id.success) return { ok: false, message: 'Some values are not valid.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('retry_dead_job', { p_job: id.data });
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: false, message: 'This job is no longer waiting for a retry.' };
  revalidatePath('/jobs');
  return { ok: true, data: true };
}
