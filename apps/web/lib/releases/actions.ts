'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { RELEASE_GENERATOR_V2 } from '@fieldbook/domain';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Dataset Studio (spec: Dataset Studio). Each action is one database function called as the
 * signed-in user; the database enforces the rules: the expert owns the split, uses must be allowed
 * by the agreements, held-out data stays out of training without an admin's exception, commercial
 * releases need both sign-offs and passing checks.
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

export async function setSplitPolicy(fd: FormData): Promise<ActionResult<null>> {
  const programId = text(fd, 'programId');
  const level = z
    .enum(['sample', 'run', 'condition', 'manufacturer', 'program'])
    .safeParse(text(fd, 'level'));
  if (!uuid.safeParse(programId).success || !level.success) return invalid();
  return call<null>(
    'set_split_policy',
    { p_program: programId, p_level: level.data, p_rationale: text(fd, 'rationale') },
    `/programs/${programId}/dataset`,
  );
}

/** Fields named side:<sample id> with value training or held_out. */
export async function assignSplit(fd: FormData): Promise<ActionResult<number>> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success) return invalid();
  const assignments = [...fd.entries()]
    .filter(([k, v]) => k.startsWith('side:') && (v === 'training' || v === 'held_out'))
    .map(([k, v]) => ({ sample_id: k.slice(5), side: String(v) }))
    .filter((a) => uuid.safeParse(a.sample_id).success);
  if (assignments.length === 0) return invalid('Choose a side for at least one sample.');
  return call<number>(
    'assign_split',
    { p_program: programId, p_assignments: assignments },
    `/programs/${programId}/dataset`,
  );
}

export async function lockSplit(fd: FormData): Promise<ActionResult<string>> {
  const programId = text(fd, 'programId');
  if (!uuid.safeParse(programId).success) return invalid();
  return call<string>('lock_split', { p_program: programId }, `/programs/${programId}/dataset`);
}

export async function createDatasetRelease(fd: FormData): Promise<ActionResult<string>> {
  const programId = text(fd, 'programId');
  const version = text(fd, 'version');
  if (!uuid.safeParse(programId).success) return invalid();
  if (!/^[0-9]+\.[0-9]+$/.test(version)) return invalid('Use a version like 1.0.');
  const uses = fd.getAll('uses').map(String);
  return call<string>(
    'create_dataset_release',
    {
      p_program: programId,
      p_generator_version: RELEASE_GENERATOR_V2,
      p: {
        version,
        uses,
        buyer: text(fd, 'buyer'),
        license: text(fd, 'license'),
        include_partial: fd.get('include_partial') === 'true',
        // Release contents (spec: Dataset Studio step 3). A form without the choice includes all.
        ...(() => {
          const chosen = fd.get('parts_chosen') === 'true';
          const parts = new Set(fd.getAll('parts').map(String));
          const has = (part: string) => !chosen || parts.has(part);
          return {
            include_evidence: has('evidence_files'),
            include_predictions: has('evaluation_set'),
            include_annotations: has('expert_annotations'),
            include_instruments: has('instrument_series'),
          };
        })(),
        held_out_exception: text(fd, 'held_out_exception'),
      },
    },
    `/programs/${programId}/dataset`,
    `/programs/${programId}`,
  );
}

export async function signRelease(fd: FormData): Promise<ActionResult<null>> {
  const releaseId = text(fd, 'releaseId');
  const kind = z.enum(['scientific', 'data_rights']).safeParse(text(fd, 'kind'));
  if (!uuid.safeParse(releaseId).success || !kind.success) return invalid();
  return call<null>(
    'sign_release',
    { p_release: releaseId, p_kind: kind.data, p_note: text(fd, 'note') },
    `/releases/${releaseId}`,
  );
}

/** Data rights review: remove a field or ingredient, or replace it with codes, then rebuild. */
export async function redactReleaseField(fd: FormData): Promise<ActionResult<null>> {
  const releaseId = text(fd, 'releaseId');
  const [target, key] = text(fd, 'field').split(':');
  const parsed = z
    .object({
      target: z.enum(['variable', 'ingredient']),
      key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
      action: z.enum(['remove', 'code']),
    })
    .safeParse({ target, key, action: text(fd, 'action') });
  if (!uuid.safeParse(releaseId).success || !parsed.success) return invalid();
  if (!text(fd, 'reason')) return { ok: false, message: 'Give the reason for the redaction.' };
  return call<null>(
    'redact_release_field',
    {
      p_release: releaseId,
      p_target: parsed.data.target,
      p_key: parsed.data.key,
      p_action: parsed.data.action,
      p_reason: text(fd, 'reason'),
    },
    `/releases/${releaseId}`,
  );
}

export async function requestRebuild(fd: FormData): Promise<ActionResult<null>> {
  const releaseId = text(fd, 'releaseId');
  if (!uuid.safeParse(releaseId).success) return invalid();
  return call<null>('request_release_rebuild', { p_release: releaseId }, `/releases/${releaseId}`);
}

export async function decideCorrection(fd: FormData): Promise<ActionResult<number>> {
  const caseId = text(fd, 'caseId');
  const releaseId = text(fd, 'releaseId');
  const decision = z.enum(['supersede', 'withdraw', 'recall']).safeParse(text(fd, 'decision'));
  if (!uuid.safeParse(caseId).success || !uuid.safeParse(releaseId).success || !decision.success)
    return invalid();
  return call<number>(
    'decide_correction_case',
    { p_case: caseId, p_decision: decision.data, p_note: text(fd, 'note') },
    `/releases/${releaseId}`,
  );
}

export async function acknowledgeNotice(fd: FormData): Promise<ActionResult<null>> {
  const caseId = text(fd, 'caseId');
  const deliveryId = text(fd, 'deliveryId');
  const releaseId = text(fd, 'releaseId');
  if (![caseId, deliveryId, releaseId].every((v) => uuid.safeParse(v).success)) return invalid();
  return call<null>(
    'acknowledge_correction_notice',
    { p_case: caseId, p_delivery: deliveryId, p_note: text(fd, 'note') },
    `/releases/${releaseId}`,
  );
}

// ---------------------------------------------------------------------------
// Buyer download links (spec: Delivery): time-limited, logged; buyers never log in. The secret
// token is generated here, shown once, and only its SHA-256 is stored.
// ---------------------------------------------------------------------------
export async function createDownloadLink(fd: FormData): Promise<ActionResult<string>> {
  const releaseId = text(fd, 'releaseId');
  const days = Number(text(fd, 'days'));
  if (!uuid.safeParse(releaseId).success) return invalid();
  if (!Number.isInteger(days) || days < 1 || days > 30)
    return invalid('A link lasts 1 to 30 days.');
  if (!text(fd, 'recipient')) return invalid('Name the recipient.');
  const { randomBytes, createHash } = await import('node:crypto');
  const token = randomBytes(32).toString('base64url');
  const r = await call<string>(
    'create_release_download_link',
    {
      p_release: releaseId,
      p_recipient: text(fd, 'recipient'),
      p_days: days,
      p_token_sha256: createHash('sha256').update(token).digest('hex'),
    },
    `/releases/${releaseId}`,
  );
  if (!r.ok) return r;
  const { requestOrigin } = await import('@/lib/http-origin');
  return { ok: true, data: `${await requestOrigin()}/d/${token}` };
}

export async function revokeDownloadLink(fd: FormData): Promise<ActionResult<null>> {
  const linkId = text(fd, 'linkId');
  if (!uuid.safeParse(linkId).success) return invalid();
  return call<null>(
    'revoke_release_download_link',
    { p_link: linkId },
    `/releases/${text(fd, 'releaseId')}`,
  );
}
