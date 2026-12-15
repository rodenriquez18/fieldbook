'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from './actions';

/**
 * M10 review controls (spec: Corrections and revision history; Detection and audit controls;
 * Payments > Disputes). Each action calls one database function as the signed-in user; the database
 * decides who may do what: only the manufacturer corrects, a second reviewer decides a dispute,
 * only reviewers request evidence and run audits, and an open audit blocks verification.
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

/** Correct one recorded value, with a reason (QA-024). Numbers stay numbers. */
export async function correctMeasurement(fd: FormData): Promise<ActionResult<string>> {
  const measurementId = text(fd, 'measurementId');
  const runId = text(fd, 'runId');
  const raw = text(fd, 'value');
  if (!uuid.safeParse(measurementId).success || !uuid.safeParse(runId).success) return invalid();
  if (raw === '') return invalid('Enter the corrected value.');
  if (!text(fd, 'reason')) return invalid('Give the reason for the correction.');
  const numeric = text(fd, 'numeric') === 'true';
  const value = numeric ? Number(raw.replace(',', '.')) : raw;
  if (numeric && !Number.isFinite(value)) return invalid('Enter a number.');
  const note = text(fd, 'note');
  return call<string>(
    'correct_measurement',
    {
      p_measurement: measurementId,
      p_entry: { value, ...(note ? { note } : {}) },
      p_reason: text(fd, 'reason'),
    },
    `/runs/${runId}`,
    `/review/${runId}`,
  );
}

export async function openDispute(fd: FormData): Promise<ActionResult<string>> {
  const runId = text(fd, 'runId');
  if (!uuid.safeParse(runId).success) return invalid();
  return call<string>(
    'open_dispute',
    { p_run: runId, p_reason: text(fd, 'reason') },
    `/runs/${runId}`,
  );
}

export async function decideDispute(fd: FormData): Promise<ActionResult<null>> {
  const disputeId = text(fd, 'disputeId');
  const runId = text(fd, 'runId');
  if (!uuid.safeParse(disputeId).success || !uuid.safeParse(runId).success) return invalid();
  const decision = text(fd, 'decision');
  if (decision !== 'uphold' && decision !== 'reject') return invalid('Choose a decision.');
  return call<null>(
    'decide_dispute',
    { p_dispute: disputeId, p_uphold: decision === 'uphold', p_note: text(fd, 'note') },
    `/review/${runId}`,
  );
}

const hours = (fd: FormData) => Number(text(fd, 'hours') || '24');

export async function requestEvidence(fd: FormData): Promise<ActionResult<string>> {
  const sampleId = text(fd, 'sampleId');
  const runId = text(fd, 'runId');
  if (!uuid.safeParse(sampleId).success || !uuid.safeParse(runId).success) return invalid();
  return call<string>(
    'request_evidence',
    { p_sample: sampleId, p_hours: hours(fd) },
    `/review/${runId}`,
  );
}

export async function requestRandomEvidence(fd: FormData): Promise<ActionResult<number>> {
  const programId = text(fd, 'programId');
  const runId = text(fd, 'runId');
  if (!uuid.safeParse(programId).success || !uuid.safeParse(runId).success) return invalid();
  return call<number>(
    'request_random_evidence',
    { p_program: programId, p_count: Number(text(fd, 'count') || '1'), p_hours: hours(fd) },
    `/review/${runId}`,
  );
}

export async function answerEvidenceRequest(
  requestId: string,
  evidenceId: string,
  sampleId: string,
): Promise<ActionResult<string>> {
  if (![requestId, evidenceId, sampleId].every((v) => uuid.safeParse(v).success)) return invalid();
  return call<string>(
    'answer_evidence_request',
    { p_request: requestId, p_evidence: evidenceId },
    `/samples/${sampleId}`,
  );
}

export async function openAudit(fd: FormData): Promise<ActionResult<string>> {
  const runId = text(fd, 'runId');
  const kind = z
    .enum(['video_call', 'site_visit', 'retained_sample', 'document_check'])
    .safeParse(text(fd, 'kind'));
  if (!uuid.safeParse(runId).success || !kind.success) return invalid();
  return call<string>(
    'open_audit',
    { p_run: runId, p_kind: kind.data, p_reason: text(fd, 'reason') },
    `/review/${runId}`,
  );
}

export async function closeAudit(fd: FormData): Promise<ActionResult<null>> {
  const auditId = text(fd, 'auditId');
  const runId = text(fd, 'runId');
  const result = text(fd, 'result');
  if (!uuid.safeParse(auditId).success || !uuid.safeParse(runId).success) return invalid();
  if (result !== 'passed' && result !== 'failed') return invalid('Choose the result.');
  return call<null>(
    'close_audit',
    { p_audit: auditId, p_passed: result === 'passed', p_note: text(fd, 'note') },
    `/review/${runId}`,
  );
}

/** EC-19: a supervisor, the company owner or a Datafield admin extends one open observation. */
export async function extendObservation(fd: FormData): Promise<ActionResult<null>> {
  const observationId = text(fd, 'observationId');
  const sampleId = text(fd, 'sampleId');
  const days = Number(text(fd, 'days'));
  if (!uuid.safeParse(observationId).success || !uuid.safeParse(sampleId).success) return invalid();
  if (!Number.isInteger(days) || days < 1 || days > 7) return invalid('Extend by 1 to 7 days.');
  if (!text(fd, 'note')) return invalid('Say why (for example a public holiday).');
  return call<null>(
    'extend_observation',
    { p_observation: observationId, p_days: days, p_note: text(fd, 'note') },
    `/samples/${sampleId}`,
  );
}

/** A designer marks a deviation protocol-breaking; the run becomes Invalid for its design. */
export async function markProtocolBreaking(fd: FormData): Promise<ActionResult<null>> {
  const deviationId = text(fd, 'deviationId');
  const runId = text(fd, 'runId');
  if (!uuid.safeParse(deviationId).success || !uuid.safeParse(runId).success) return invalid();
  if (!text(fd, 'reason')) return invalid('Say why the deviation breaks the protocol.');
  return call<null>(
    'mark_deviation_protocol_breaking',
    { p_deviation: deviationId, p_reason: text(fd, 'reason') },
    `/review/${runId}`,
    `/runs/${runId}`,
  );
}

/** Verify a run's production before its observations finish (decision 0006: milestone terms). */
export async function reviewProduction(fd: FormData): Promise<ActionResult<string>> {
  const runId = text(fd, 'runId');
  const revision = Number(text(fd, 'revision'));
  if (!uuid.safeParse(runId).success || !Number.isInteger(revision)) return invalid();
  return call<string>(
    'review_production',
    { p_run: runId, p_revision: revision, p_note: text(fd, 'note') },
    `/review/${runId}`,
    '/review',
  );
}
