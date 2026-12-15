'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * M6 actions on samples and runs: moves and shipping, splitting, ending a sample, incidents,
 * reassignment and the device's unsent-work report. Each calls one database function as the
 * signed-in user; the database checks roles, tenancy and state (QA-008, QA-009, QA-048).
 */
const uuid = z.string().uuid();
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const invalid = (message = 'Some values are not valid.') => ({ ok: false as const, message });

async function call<T = unknown>(
  fn: string,
  args: Record<string, unknown>,
): Promise<ActionResult<T>> {
  await requireActiveUser();
  const supabase = await createClient();
  const { data, error } = await (
    supabase as unknown as {
      rpc: (
        f: string,
        a: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: { message: string } | null }>;
    }
  ).rpc(fn, args);
  if (error) return { ok: false, message: error.message };
  return { ok: true, data: data as T };
}

function done<T>(r: ActionResult<T>, ...paths: string[]): ActionResult<T> {
  if (r.ok) for (const p of paths) revalidatePath(p);
  return r;
}

export async function recordCustody(fd: FormData): Promise<ActionResult<string>> {
  const sample = text(fd, 'sampleId');
  const kind = z.enum(['moved', 'shipped', 'received']).safeParse(text(fd, 'kind'));
  if (!uuid.safeParse(sample).success || !kind.success) return invalid();
  return done(
    await call<string>('record_custody', {
      p_sample: sample,
      p_kind: kind.data,
      p_note: text(fd, 'note'),
      p_location: text(fd, 'location') || null,
    }),
    `/samples/${sample}`,
  );
}

export async function splitSample(fd: FormData): Promise<ActionResult<string[]>> {
  const sample = text(fd, 'sampleId');
  const count = Number(text(fd, 'count'));
  if (!uuid.safeParse(sample).success || !Number.isInteger(count))
    return invalid('Enter how many child samples.');
  return done(
    await call<string[]>('sub_sample', {
      p_sample: sample,
      p_count: count,
      p_note: text(fd, 'note'),
    }),
    `/samples/${sample}`,
  );
}

export async function endSample(fd: FormData): Promise<ActionResult<number>> {
  const sample = text(fd, 'sampleId');
  const status = z
    .enum(['consumed', 'destroyed', 'lost', 'transferred'])
    .safeParse(text(fd, 'status'));
  if (!uuid.safeParse(sample).success || !status.success) return invalid();
  return done(
    await call<number>('end_sample', {
      p_sample: sample,
      p_status: status.data,
      p_reason: text(fd, 'reason'),
    }),
    `/samples/${sample}`,
  );
}

export async function reportIncident(fd: FormData): Promise<ActionResult<string>> {
  const run = text(fd, 'runId');
  const requestId = text(fd, 'requestId');
  if (!uuid.safeParse(run).success || !uuid.safeParse(requestId).success) return invalid();
  return done(
    await call<string>('report_incident', {
      p_run: run,
      p_request_id: requestId,
      p_what: text(fd, 'what'),
      p_actions: text(fd, 'actions'),
      p_safety_stop: fd.get('safetyStop') === 'on',
    }),
    `/runs/${run}`,
  );
}

/** Link a photo of the run to an incident (spec: Incidents and safety: photos). */
export async function attachIncidentPhoto(
  incidentId: string,
  evidenceId: string,
  runId: string,
): Promise<ActionResult<null>> {
  if (![incidentId, evidenceId, runId].every((v) => uuid.safeParse(v).success)) return invalid();
  return done(
    await call<null>('attach_incident_evidence', {
      p_incident: incidentId,
      p_evidence: evidenceId,
    }),
    `/runs/${runId}`,
  );
}

export async function reassignRun(fd: FormData): Promise<ActionResult> {
  const run = text(fd, 'runId');
  const user = text(fd, 'userId');
  if (!uuid.safeParse(run).success || (user && !uuid.safeParse(user).success)) return invalid();
  return done(await call('reassign_run', { p_run: run, p_user: user || null }), `/runs/${run}`);
}

/** The device reports how much unsent work it holds for this user (spec: Saved vs received). */
export async function reportUnsentWork(input: {
  deviceId: string;
  deviceLabel: string;
  count: number;
  oldest: string | null;
}): Promise<ActionResult> {
  const parsed = z
    .object({
      deviceId: z.string().min(8).max(64),
      deviceLabel: z.string().max(120),
      count: z.number().int().min(0).max(10000),
      oldest: z.string().datetime({ offset: true }).nullable(),
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  return call('report_unsent_work', {
    p_device_id: parsed.data.deviceId,
    p_device_label: parsed.data.deviceLabel,
    p_count: parsed.data.count,
    p_oldest: parsed.data.oldest,
  });
}
