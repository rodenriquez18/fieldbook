'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * The supervisor step (Rod: option A). A supervisor or owner sends a held submission to Tenkara or
 * returns it to the operator with a note; the operator sends a returned one back. The database
 * checks roles, tenancy and state; these only pass the form on.
 */
const uuid = z.string().uuid();
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

async function call(
  fn: string,
  args: Record<string, unknown>,
  runId: string,
): Promise<ActionResult> {
  await requireActiveUser();
  const supabase = await createClient();
  const { error } = await (
    supabase as unknown as {
      rpc: (
        f: string,
        a: Record<string, unknown>,
      ) => Promise<{ error: { message: string } | null }>;
    }
  ).rpc(fn, args);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/runs/${runId}`);
  revalidatePath('/tasks');
  return { ok: true, data: undefined };
}

function ids(fd: FormData) {
  const hold = text(fd, 'holdId');
  const run = text(fd, 'runId');
  return uuid.safeParse(hold).success && uuid.safeParse(run).success ? { hold, run } : null;
}

export async function releaseToTenkara(fd: FormData): Promise<ActionResult> {
  const p = ids(fd);
  if (!p) return { ok: false, message: 'Some values are not valid.' };
  return call('release_to_tenkara', { p_hold: p.hold, p_note: text(fd, 'note') }, p.run);
}

export async function returnToOperator(fd: FormData): Promise<ActionResult> {
  const p = ids(fd);
  if (!p) return { ok: false, message: 'Some values are not valid.' };
  if (!text(fd, 'note')) return { ok: false, message: 'Say what the operator should fix.' };
  return call('return_to_operator', { p_hold: p.hold, p_note: text(fd, 'note') }, p.run);
}

export async function resendToSupervisor(fd: FormData): Promise<ActionResult> {
  const p = ids(fd);
  if (!p) return { ok: false, message: 'Some values are not valid.' };
  return call('resend_to_supervisor', { p_hold: p.hold }, p.run);
}
