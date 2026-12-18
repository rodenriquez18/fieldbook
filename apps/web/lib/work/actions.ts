'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { EXPERIMENT_OUTCOMES, type DATA_QUALITY_STATUSES } from '@fieldbook/domain';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { valuesSchema } from './entry-schema';

/**
 * Server actions for the M3 slice. Each one calls a database function as the signed-in user, so
 * the database decides what is allowed (roles, tenancy, state) and RLS applies. The service-role
 * client is used only to issue a signed upload URL, after register_evidence has authorised it.
 * Database messages are plain English written for these screens.
 */

export type ActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; message: string; hint?: string };

const uuid = z.string().uuid();
/** The device's clock when it sends (ADR 0009); optional for older clients. */
const deviceNow = z.string().datetime({ offset: true }).optional();
const outcome = z.enum(EXPERIMENT_OUTCOMES);

function failure(error: { message: string; hint?: string | null }): {
  ok: false;
  message: string;
  hint?: string;
} {
  return error.hint
    ? { ok: false, message: error.message, hint: error.hint }
    : { ok: false, message: error.message };
}

async function rpc<T>(
  fn: string,
  args: Record<string, unknown>,
  deviceNow?: string,
): Promise<ActionResult<T>> {
  await requireActiveUser();
  const supabase = await createClient();
  // The generated types know every function; the names here are checked by the tests that call them.
  const call = (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => PromiseLike<{ data: T; error: { message: string; hint?: string | null } | null }> & {
      setHeader(
        name: string,
        value: string,
      ): PromiseLike<{
        data: T;
        error: { message: string; hint?: string | null } | null;
      }>;
    }
  ).call(supabase, fn, args);
  // The device's clock when it sent this (ADR 0009): the database keeps the gap to its own clock.
  const { data, error } = await (deviceNow ? call.setHeader('x-device-now', deviceNow) : call);
  if (error) return failure(error);
  return { ok: true, data };
}

function invalid(): { ok: false; message: string } {
  return { ok: false, message: 'Some values are not valid.' };
}

// ---------------------------------------------------------------------------
// Manufacturer
// ---------------------------------------------------------------------------
const acceptance = z.object({
  agreementId: uuid,
  fullName: z.string().trim().min(2).max(200),
  jobTitle: z.string().trim().min(2).max(200),
  termsSha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * Clickwrap acceptance (spec: Signing): the owner's typed name and title, the fingerprint of the
 * text they read, and the request's IP address and device, recorded by the database.
 */
export async function acceptAgreement(input: {
  agreementId: string;
  fullName: string;
  jobTitle: string;
  termsSha256: string;
}): Promise<ActionResult<string>> {
  const parsed = acceptance.safeParse(input);
  if (!parsed.success) return { ok: false, message: 'Type your full name and job title.' };
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || h.get('x-real-ip') || '';
  const r = await rpc<string>('accept_agreement', {
    p_agreement: parsed.data.agreementId,
    p_full_name: parsed.data.fullName,
    p_job_title: parsed.data.jobTitle,
    p_terms_sha256: parsed.data.termsSha256,
    p_ip: ip,
    p_user_agent: h.get('user-agent') ?? '',
  });
  revalidatePath('/', 'layout');
  return r;
}

export async function commitRun(runId: string): Promise<ActionResult<string>> {
  if (!uuid.safeParse(runId).success) return invalid();
  const r = await rpc<string>('commit_run', { p_run: runId });
  revalidatePath(`/runs/${runId}`);
  return r;
}

const values = valuesSchema;

/** One batch charge: the amount charged and a received lot (receipt) or another lot. */
const chargeEntry = z.object({
  quantity: z.number().positive(),
  lot: z.string().max(120).optional(),
  receipt_id: uuid.optional(),
  note: z.string().max(1000).optional(),
});
export type ChargeEntry = z.infer<typeof chargeEntry>;

/** Correct a batch charge after production, with a reason (the run goes back to review). */
export async function correctBatchCharge(input: {
  chargeId: string;
  runId: string;
  entry: ChargeEntry;
  reason: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      chargeId: uuid,
      runId: uuid,
      entry: chargeEntry,
      reason: z.string().min(1).max(1000),
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const r = await rpc<string>('correct_batch_charge', {
    p_charge: parsed.data.chargeId,
    p_entry: parsed.data.entry,
    p_reason: parsed.data.reason,
  });
  revalidatePath(`/runs/${parsed.data.runId}`);
  revalidatePath(`/runs/${parsed.data.runId}/batch-sheet`);
  return r;
}

export async function logProduction(input: {
  runId: string;
  requestId: string;
  producedAt: string;
  values: Record<string, { value: unknown; unit?: string; note?: string; equipment_id?: string }>;
  charges?: Record<string, ChargeEntry>;
  deviceNow?: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      runId: uuid,
      requestId: uuid,
      producedAt: z.string().datetime({ offset: true }),
      values,
      charges: z.record(z.string(), chargeEntry).optional(),
      deviceNow,
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const r = await rpc<string>(
    'log_production',
    {
      p_run: parsed.data.runId,
      p_request_id: parsed.data.requestId,
      p_produced_at: parsed.data.producedAt,
      p_values: parsed.data.values,
      p_charges: parsed.data.charges ?? {},
    },
    parsed.data.deviceNow,
  );
  revalidatePath(`/runs/${parsed.data.runId}`);
  return r;
}

/**
 * Record one step of a run at the moment it happens (ADR 0009): its start and finish as the device
 * read them, the values recorded at it (judgment calls among them), and the device's clock now, so
 * the server keeps the gap between the two clocks. The request id makes a retry return the same record.
 */
export async function recordRunStep(input: {
  runId: string;
  stepId: string;
  requestId: string;
  startedAt: string | null;
  endedAt: string | null;
  deviceNow: string;
  values: Record<string, { value: unknown; unit?: string; note?: string; equipment_id?: string }>;
  note?: string;
  /** Photos and videos sent from the step (ADR 0009). */
  evidence?: string[];
}): Promise<ActionResult<string>> {
  const time = z.string().datetime({ offset: true });
  const parsed = z
    .object({
      runId: uuid,
      stepId: uuid,
      requestId: uuid,
      startedAt: time.nullable(),
      endedAt: time.nullable(),
      deviceNow: time,
      values,
      note: z.string().max(1000).optional(),
      evidence: z.array(uuid).max(20).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const r = await rpc<string>('record_run_step', {
    p_run: parsed.data.runId,
    p_step: parsed.data.stepId,
    p_request_id: parsed.data.requestId,
    p_started_at: parsed.data.startedAt,
    p_ended_at: parsed.data.endedAt,
    p_values: parsed.data.values,
    p_device_now: parsed.data.deviceNow,
    p_note: parsed.data.note ?? '',
    p_evidence: parsed.data.evidence ?? [],
  });
  revalidatePath(`/runs/${parsed.data.runId}`);
  return r;
}

/**
 * Scan a label. With `expectedSampleId` (the task being worked on), another sample is refused
 * before anything is recorded and the message names both (QA-008).
 */
export async function scanSample(
  code: string,
  method: 'camera' | 'typed',
  expectedSampleId?: string | null,
): Promise<ActionResult<{ sampleId: string; observationId: string | null }>> {
  const parsed = z
    .object({
      code: z.string().trim().min(3).max(40),
      method: z.enum(['camera', 'typed']),
      expected: uuid.nullable(),
    })
    .safeParse({ code, method, expected: expectedSampleId ?? null });
  if (!parsed.success) return invalid();
  const r = await rpc<{ sample_id: string; open_observation_id: string | null }[]>('scan_sample', {
    p_code: parsed.data.code,
    p_method: parsed.data.method,
    p_expected_sample: parsed.data.expected,
  });
  if (!r.ok) return r;
  const row = r.data[0];
  if (!row) return { ok: false, message: 'No sample with that ID in your work.' };
  return { ok: true, data: { sampleId: row.sample_id, observationId: row.open_observation_id } };
}

const evidenceInput = z.object({
  kind: z.enum(['photo', 'video']).default('photo'),
  requestId: uuid,
  runId: uuid,
  sampleId: uuid.nullable(),
  observationId: uuid.nullable(),
  mimeType: z.enum([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
  ]),
  byteSize: z.number().int().positive().max(52428800),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  captureMethod: z.enum(['in_app', 'file_picker']),
  quality: z.record(z.string(), z.union([z.number(), z.string().max(200)])),
  overrideReason: z.string().max(500).nullable(),
  capturedAt: z.string().datetime({ offset: true }),
  captureSessionId: uuid,
  device: z.string().max(200),
  deviceNow,
});

/**
 * Register a photo, then hand back a short-lived signed URL so the device uploads the original
 * straight to private storage (Vercel never carries the file).
 */
export async function startEvidenceUpload(
  input: z.input<typeof evidenceInput>,
): Promise<ActionResult<{ evidenceId: string; signedUrl: string }>> {
  const parsed = evidenceInput.safeParse(input);
  if (!parsed.success) return invalid();
  const e = parsed.data;
  const r = await rpc<{ evidence_id: string; storage_path: string }[]>(
    'register_evidence',
    {
      p_request_id: e.requestId,
      p_run: e.runId,
      p_sample: e.sampleId,
      p_observation: e.observationId,
      p_kind: e.kind,
      p_mime_type: e.mimeType,
      p_byte_size: e.byteSize,
      p_sha256: e.sha256,
      p_width: e.width,
      p_height: e.height,
      p_capture_method: e.captureMethod,
      p_quality: e.quality,
      p_override_reason: e.overrideReason,
      p_client_captured_at: e.capturedAt,
      p_capture_session: e.captureSessionId,
      p_device: e.device,
    },
    e.deviceNow,
  );
  if (!r.ok) return r;
  const row = r.data[0];
  if (!row) return { ok: false, message: 'The file could not be registered.' };
  // Authorised above by register_evidence (as the user); only now does the server sign the upload.
  const signed = await createAdminClient()
    .storage.from('evidence-originals')
    .createSignedUploadUrl(row.storage_path);
  if (signed.error) return { ok: false, message: 'The upload could not be prepared. Try again.' };
  return { ok: true, data: { evidenceId: row.evidence_id, signedUrl: signed.data.signedUrl } };
}

/**
 * Where a photo was taken (spec: Evidence capture, location with consent). The database stores it
 * only while the program requires it and the manufacturer consented; otherwise it refuses.
 */
export async function recordEvidenceLocation(
  evidenceId: string,
  location: { latitude: number; longitude: number; accuracy: number | null },
): Promise<ActionResult<null>> {
  const parsed = z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracy: z.number().min(0).nullable(),
    })
    .safeParse(location);
  if (!uuid.safeParse(evidenceId).success || !parsed.success) return invalid();
  return rpc<null>('record_evidence_location', {
    p_evidence: evidenceId,
    p_latitude: parsed.data.latitude,
    p_longitude: parsed.data.longitude,
    p_accuracy_m: parsed.data.accuracy,
  });
}

export async function confirmEvidence(evidenceId: string): Promise<ActionResult<string>> {
  if (!uuid.safeParse(evidenceId).success) return invalid();
  return rpc<string>('confirm_evidence', { p_evidence: evidenceId });
}

export async function submitObservation(input: {
  observationId: string;
  requestId: string;
  scanMethod: 'camera' | 'typed';
  values: Record<string, { value: unknown; unit?: string; note?: string }>;
  note?: string;
  deviceNow?: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      observationId: uuid,
      requestId: uuid,
      scanMethod: z.enum(['camera', 'typed']),
      values,
      note: z.string().max(2000).optional(),
      deviceNow,
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const r = await rpc<string>(
    'submit_observation',
    {
      p_observation: parsed.data.observationId,
      p_request_id: parsed.data.requestId,
      p_scan_method: parsed.data.scanMethod,
      p_values: parsed.data.values,
      p_note: parsed.data.note ?? '',
    },
    parsed.data.deviceNow,
  );
  // No revalidation: the form keeps showing "Received" (pages read fresh data on the next visit).
  return r;
}

/**
 * An unscheduled check of a sample (spec: Statuses > unscheduled observations): any time, with its
 * real timestamp and day offset; it never fills a missed scheduled observation (QA-034).
 */
export async function recordUnscheduledObservation(input: {
  sampleId: string;
  requestId: string;
  scanMethod: 'camera' | 'typed';
  values: Record<string, { value: unknown; unit?: string; note?: string }>;
  note?: string;
  deviceNow?: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      sampleId: uuid,
      requestId: uuid,
      scanMethod: z.enum(['camera', 'typed']),
      values,
      note: z.string().max(2000).optional(),
      deviceNow,
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  return rpc<string>(
    'record_unscheduled_observation',
    {
      p_sample: parsed.data.sampleId,
      p_request_id: parsed.data.requestId,
      p_scan_method: parsed.data.scanMethod,
      p_values: parsed.data.values,
      p_note: parsed.data.note ?? '',
    },
    parsed.data.deviceNow,
  );
}

export async function proposeOutcome(runId: string, value: string): Promise<ActionResult<null>> {
  const parsed = z.object({ runId: uuid, value: outcome }).safeParse({ runId, value });
  if (!parsed.success) return invalid();
  const r = await rpc<null>('propose_outcome', {
    p_run: parsed.data.runId,
    p_outcome: parsed.data.value,
  });
  revalidatePath(`/runs/${runId}`);
  return r;
}

// ---------------------------------------------------------------------------
// Datafield staff
// ---------------------------------------------------------------------------
const decision = z.enum(['verified', 'needs_correction', 'invalid']);

export async function reviewRun(input: {
  runId: string;
  revision: number;
  stage: 'data' | 'expert';
  decision: string;
  outcome: string | null;
  note: string;
  fields?: { measurementId: string; instruction: string }[];
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      runId: uuid,
      revision: z.number().int().positive(),
      stage: z.enum(['data', 'expert']),
      decision,
      outcome: outcome.nullable(),
      note: z.string().max(4000),
      fields: z
        .array(z.object({ measurementId: uuid, instruction: z.string().trim().min(1).max(500) }))
        .max(50)
        .default([]),
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const d = parsed.data;
  const r = await rpc<string>(d.stage === 'data' ? 'review_run' : 'expert_verify_run', {
    p_run: d.runId,
    p_revision: d.revision,
    p_decision: d.decision,
    p_outcome: d.outcome,
    p_note: d.note,
    // Field-level instructions go with a data review's Needs correction (spec: Stage 2).
    ...(d.stage === 'data'
      ? {
          p_fields: d.fields.map((f) => ({
            measurement_id: f.measurementId,
            instruction: f.instruction,
          })),
        }
      : {}),
  });
  revalidatePath(`/review/${d.runId}`);
  return r;
}

export async function addAnnotation(input: {
  runId: string;
  level: string;
  statement: string;
  confidence: string;
  evidenceIds: string[];
  alternatives: string;
  limitations: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      runId: uuid,
      level: z.enum([
        'observed_fact',
        'interpretation',
        'hypothesis',
        'supported_causal_conclusion',
      ]),
      statement: z.string().trim().min(1).max(2000),
      confidence: z.enum(['low', 'medium', 'high']),
      evidenceIds: z.array(uuid).max(50),
      alternatives: z.string().max(2000),
      limitations: z.string().max(2000),
    })
    .safeParse(input);
  if (!parsed.success) return invalid();
  const d = parsed.data;
  const r = await rpc<string>('add_expert_annotation', {
    p_run: d.runId,
    p_level: d.level,
    p_statement: d.statement,
    p_confidence: d.confidence,
    p_evidence_ids: d.evidenceIds,
    p_alternatives: d.alternatives,
    p_limitations: d.limitations,
  });
  revalidatePath(`/review/${d.runId}`);
  return r;
}

export async function simulateDays(runId: string, days: number): Promise<ActionResult<null>> {
  const parsed = z
    .object({ runId: uuid, days: z.number().int().min(1).max(60) })
    .safeParse({ runId, days });
  if (!parsed.success) return invalid();
  const r = await rpc<null>('simulate_days_passing', { p_run: runId, p_days: days });
  revalidatePath('/', 'layout');
  return r;
}

export async function createRelease(
  programId: string,
  version: string,
): Promise<ActionResult<string>> {
  const parsed = z
    .object({ programId: uuid, version: z.string().regex(/^[0-9]+\.[0-9]+$/) })
    .safeParse({ programId, version });
  if (!parsed.success) return invalid();
  // New releases always use the current generator (v2); older releases keep the one they pinned.
  const { RELEASE_GENERATOR_V2 } = await import('@fieldbook/domain');
  const r = await rpc<string>('create_dataset_release', {
    p_program: programId,
    p_generator_version: RELEASE_GENERATOR_V2,
    p: { version },
  });
  revalidatePath(`/programs/${programId}`);
  return r;
}

export async function publishRelease(releaseId: string): Promise<ActionResult<string>> {
  if (!uuid.safeParse(releaseId).success) return invalid();
  const r = await rpc<string>('publish_release', { p_release: releaseId });
  revalidatePath(`/releases/${releaseId}`);
  return r;
}

/** Statuses accepted from forms, re-exported for client components. */
export type QualityStatus = (typeof DATA_QUALITY_STATUSES)[number];
