'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Manual checklist tasks and retained samples (spec: Instructions and checklist; Detection and
 * audit controls). Each action is one database function called as the signed-in user, which checks
 * the role and company; the server signs an upload only after the database has authorised it.
 */
const uuid = z.string().uuid();
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const invalid = (message = 'Some values are not valid.') => ({ ok: false as const, message });

async function call<T>(
  fn: string,
  args: Record<string, unknown>,
  ...paths: string[]
): Promise<ActionResult<T>> {
  await requireActiveUser();
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(fn, args);
  if (error) return { ok: false, message: error.message };
  for (const p of paths) revalidatePath(p);
  return { ok: true, data: data as T };
}

export async function addChecklistItem(fd: FormData): Promise<ActionResult<string>> {
  const programId = text(fd, 'programId');
  const orgId = text(fd, 'orgId');
  const assignmentId = text(fd, 'assignmentId');
  const runId = text(fd, 'runId');
  const due = text(fd, 'dueDate');
  const title = text(fd, 'title');
  if (![programId, orgId, assignmentId].every((v) => uuid.safeParse(v).success)) return invalid();
  if (runId && !uuid.safeParse(runId).success) return invalid();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return invalid('Choose a valid due date.');
  if (title.length < 1 || title.length > 200)
    return invalid('Give the task a title of up to 200 characters.');
  return call<string>(
    'add_checklist_item',
    {
      p_assignment: assignmentId,
      p_run: runId || null,
      p_sample: null,
      p_title: title,
      p_instructions: text(fd, 'instructions'),
      p_due_date: due || null,
      p_requires_proof: fd.get('requiresProof') === 'on',
    },
    `/programs/${programId}/manufacturers/${orgId}`,
  );
}

export async function closeChecklistItem(fd: FormData): Promise<ActionResult<null>> {
  const itemId = text(fd, 'itemId');
  if (!uuid.safeParse(itemId).success) return invalid();
  return call<null>(
    'mark_checklist_item_not_applicable',
    { p_item: itemId, p_reason: text(fd, 'reason') },
    `/checklist/${itemId}`,
  );
}

/** Empty means off (the default). */
export async function setRetainedSampleRate(fd: FormData): Promise<ActionResult<null>> {
  const programId = text(fd, 'programId');
  const raw = text(fd, 'every');
  const every = raw === '' ? null : z.coerce.number().int().min(1).max(1000).safeParse(raw);
  if (!uuid.safeParse(programId).success || (every !== null && !every.success))
    return invalid('Enter a whole number from 1 to 1000, or leave it empty to turn it off.');
  return call<null>(
    'set_retained_sample_rate',
    { p_program: programId, p_every: every === null ? null : every.data },
    `/programs/${programId}`,
  );
}

/** Register a proof file, then hand back a short-lived signed URL for a direct upload. */
export async function startChecklistProof(input: {
  itemId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
}): Promise<ActionResult<{ signedUrl: string }>> {
  const parsed = z
    .object({
      itemId: uuid,
      fileName: z.string().min(1).max(200),
      mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
      byteSize: z.number().int().min(1).max(20_971_520),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .safeParse(input);
  if (!parsed.success) return invalid('Choose a PDF, JPEG or PNG file of up to 20 MB.');
  const p = parsed.data;
  const r = await call<string>('register_checklist_proof', {
    p_item: p.itemId,
    p_file_name: p.fileName,
    p_mime_type: p.mimeType,
    p_byte_size: p.byteSize,
    p_sha256: p.sha256,
  });
  if (!r.ok) return r;
  // Authorised above by register_checklist_proof (as the user); only now is the upload signed.
  const signed = await createAdminClient()
    .storage.from('checklist-proofs')
    .createSignedUploadUrl(r.data);
  if (signed.error) return invalid('The upload could not be prepared. Try again.');
  return { ok: true, data: { signedUrl: signed.data.signedUrl } };
}

export async function confirmChecklistProof(itemId: string): Promise<ActionResult<string>> {
  if (!uuid.safeParse(itemId).success) return invalid();
  return call<string>('confirm_checklist_proof', { p_item: itemId }, `/checklist/${itemId}`);
}

export async function completeChecklistItem(fd: FormData): Promise<ActionResult<null>> {
  const itemId = text(fd, 'itemId');
  if (!uuid.safeParse(itemId).success) return invalid();
  return call<null>(
    'complete_checklist_item',
    { p_item: itemId, p_note: text(fd, 'note') },
    `/checklist/${itemId}`,
    '/today',
    '/tasks',
  );
}
