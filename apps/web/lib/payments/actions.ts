'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/work/actions';

/**
 * Payments (spec: Payments; Notifications and payment workflow). Fieldbook records payments made
 * outside the app; it never moves money. Every action is one database function called as the
 * signed-in user, and the database enforces who may do what: approvers with two-step sign-in who
 * reviewed none of the runs, a second approver above the threshold, finance alone releases with
 * proof and a reference, and the company owner confirms or disputes.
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

/** Amounts typed by a person ("1,000.50") to minor units for a currency with 2 decimals (0 for JPY-like). */
function minorUnits(value: string, currency: string): number | null {
  const n = Number(value.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return Math.round(n * 10 ** digits);
}

export async function approvePayment(fd: FormData): Promise<ActionResult<string>> {
  const assignmentId = text(fd, 'assignmentId');
  const key = text(fd, 'idempotencyKey');
  if (!uuid.safeParse(assignmentId).success || !uuid.safeParse(key).success) return invalid();
  return call<string>(
    'approve_payment',
    { p_assignment: assignmentId, p_idempotency_key: key },
    `/payments/${assignmentId}`,
    '/payments',
  );
}

export async function secondApprovePayment(fd: FormData): Promise<ActionResult<null>> {
  const paymentId = text(fd, 'paymentId');
  const assignmentId = text(fd, 'assignmentId');
  if (!uuid.safeParse(paymentId).success || !uuid.safeParse(assignmentId).success) return invalid();
  return call<null>(
    'second_approve_payment',
    { p_payment: paymentId },
    `/payments/${assignmentId}`,
  );
}

export async function reversePayment(fd: FormData): Promise<ActionResult<null>> {
  const paymentId = text(fd, 'paymentId');
  const assignmentId = text(fd, 'assignmentId');
  if (!uuid.safeParse(paymentId).success || !uuid.safeParse(assignmentId).success) return invalid();
  return call<null>(
    'reverse_payment',
    { p_payment: paymentId, p_reason: text(fd, 'reason') },
    `/payments/${assignmentId}`,
  );
}

export async function resolveReconciliation(fd: FormData): Promise<ActionResult<null>> {
  const itemId = text(fd, 'itemId');
  const assignmentId = text(fd, 'assignmentId');
  const status = z
    .enum(['offset', 'repayment_requested', 'resolved'])
    .safeParse(text(fd, 'status'));
  if (!uuid.safeParse(itemId).success || !uuid.safeParse(assignmentId).success || !status.success)
    return invalid();
  return call<null>(
    'resolve_reconciliation',
    { p_item: itemId, p_status: status.data, p_note: text(fd, 'note') },
    `/payments/${assignmentId}`,
  );
}

export async function setSecondApprovalThreshold(fd: FormData): Promise<ActionResult<null>> {
  const currency = text(fd, 'currency').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return invalid('Enter a three-letter currency code.');
  const amount = minorUnits(text(fd, 'amount'), currency);
  if (amount === null) return invalid('Enter a valid amount.');
  return call<null>(
    'set_second_approval_threshold',
    { p_currency: currency, p_threshold_minor: amount },
    '/payments',
  );
}

/** Register an invoice or proof of transfer, then sign its upload (the database authorised it). */
export async function startPaymentDocument(input: {
  assignmentId: string;
  paymentId: string | null;
  kind: 'invoice' | 'proof_of_transfer';
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
}): Promise<ActionResult<{ documentId: string; signedUrl: string }>> {
  const parsed = z
    .object({
      assignmentId: uuid,
      paymentId: uuid.nullable(),
      kind: z.enum(['invoice', 'proof_of_transfer']),
      fileName: z.string().min(1).max(200),
      mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
      byteSize: z.number().int().positive().max(20971520),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .safeParse(input);
  if (!parsed.success) return invalid('Choose a PDF, JPEG or PNG file of up to 20 MB.');
  const p = parsed.data;
  const r = await call<{ id: string; storage_path: string }[]>('register_payment_document', {
    p_assignment: p.assignmentId,
    p_payment: p.paymentId,
    p_kind: p.kind,
    p_file_name: p.fileName,
    p_mime_type: p.mimeType,
    p_byte_size: p.byteSize,
    p_sha256: p.sha256,
  });
  if (!r.ok) return r;
  const row = r.data[0];
  if (!row) return invalid('The document could not be registered.');
  const signed = await createAdminClient()
    .storage.from('finance-documents')
    .createSignedUploadUrl(row.storage_path);
  if (signed.error) return invalid('The upload could not be prepared. Try again.');
  return { ok: true, data: { documentId: row.id, signedUrl: signed.data.signedUrl } };
}

export async function confirmPaymentDocument(
  documentId: string,
  path: string,
): Promise<ActionResult<string>> {
  if (!uuid.safeParse(documentId).success) return invalid();
  return call<string>('confirm_payment_document', { p_document: documentId }, path);
}

export async function releasePayment(input: {
  paymentId: string;
  assignmentId: string;
  proofId: string;
  reference: string;
  split: boolean;
}): Promise<ActionResult<string>> {
  if (![input.paymentId, input.assignmentId, input.proofId].every((v) => uuid.safeParse(v).success))
    return invalid();
  return call<string>(
    'release_payment',
    {
      p_payment: input.paymentId,
      p_proof: input.proofId,
      p_bank_reference: input.reference,
      p_split_transfer: input.split,
    },
    `/payments/${input.assignmentId}`,
  );
}

export async function confirmPayment(fd: FormData): Promise<ActionResult<null>> {
  const paymentId = text(fd, 'paymentId');
  const currency = text(fd, 'currency');
  if (!uuid.safeParse(paymentId).success || !/^[A-Z]{3}$/.test(currency)) return invalid();
  const amount = minorUnits(text(fd, 'amount'), currency);
  if (amount === null) return invalid('Enter the amount you received.');
  return call<null>(
    'confirm_payment',
    { p_payment: paymentId, p_amount_received_minor: amount },
    '/company/payments',
  );
}

export async function disputePayment(fd: FormData): Promise<ActionResult<null>> {
  const paymentId = text(fd, 'paymentId');
  if (!uuid.safeParse(paymentId).success) return invalid();
  return call<null>(
    'dispute_payment',
    { p_payment: paymentId, p_reason: text(fd, 'reason') },
    '/company/payments',
  );
}

export async function setEarningsVisibility(fd: FormData): Promise<ActionResult<null>> {
  const orgId = text(fd, 'organizationId');
  if (!uuid.safeParse(orgId).success) return invalid();
  return call<null>(
    'set_earnings_visibility',
    { p_org: orgId, p_visible: text(fd, 'visible') === 'true' },
    '/company/payments',
  );
}

/** A payment approver records an SLA deduction for one run, with a reason the manufacturer sees. */
export async function recordDeduction(fd: FormData): Promise<ActionResult<string>> {
  const run = text(fd, 'runId');
  const assignment = text(fd, 'assignmentId');
  if (!uuid.safeParse(run).success || !uuid.safeParse(assignment).success) return invalid();
  const amount = minorUnits(text(fd, 'amount'), text(fd, 'currency') || 'USD');
  if (amount === null || amount <= 0) return invalid('Enter the amount to deduct.');
  if (!text(fd, 'reason')) return invalid('Give the reason the manufacturer will see.');
  return call<string>(
    'record_deduction',
    { p_run: run, p_amount_minor: amount, p_reason: text(fd, 'reason') },
    `/payments/${assignment}`,
    '/company/payments',
  );
}
