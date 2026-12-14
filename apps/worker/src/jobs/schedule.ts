import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The schedule tick (spec: Statuses; Operator experience > reminders by email). Every few minutes
 * the worker:
 * 1. marks scheduled observations past their late limit as Missed (QA-014);
 * 2. re-checks qualifications for instruments whose calibration has expired (QA-047);
 * 3. expires evidence requests past their time limit (QA-029);
 * 4. emails each person with work due today or overdue, once per local day, from 07:00 in their
 *    company's time zone. Email goes through Resend's HTTP API when RESEND_API_KEY and
 *    REMINDER_FROM are set; otherwise the reminder is recorded as not sent. iPhones restrict push
 *    and background sync, which is why reminders are email.
 * Reminders carry counts and a sign-in link only: never sample results, photos or program details.
 */
export interface Reminder {
  readonly user_id: string;
  readonly email: string;
  readonly local_day: string;
  readonly due_count: number;
  readonly overdue_count: number;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function reminderText(r: Reminder, appUrl: string): { subject: string; text: string } {
  const parts = [
    r.due_count > 0 ? `${r.due_count} due today` : null,
    r.overdue_count > 0 ? `${r.overdue_count} overdue` : null,
  ].filter(Boolean);
  return {
    subject: `Fieldbook: ${parts.join(', ')}`,
    text: [
      `You have sample check-ins waiting in Fieldbook: ${parts.join(', ')}.`,
      'Overdue check-ins are still accepted until their late limit.',
      '',
      `Open today's work: ${appUrl.replace(/\/$/, '')}/today`,
    ].join('\n'),
  };
}

export async function sendReminders(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  fetchImpl: Fetch = fetch,
): Promise<number> {
  const { data, error } = await db.rpc('due_reminders');
  if (error) throw new Error(`due_reminders failed: ${error.message}`);
  const due = (data ?? []) as Reminder[];
  const configured = Boolean(env.RESEND_API_KEY && env.REMINDER_FROM && env.APP_URL);
  for (const r of due) {
    let status: 'sent' | 'not_sent' = 'not_sent';
    let detail = 'email not configured';
    if (configured) {
      const { subject, text } = reminderText(r, env.APP_URL ?? '');
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY ?? ''}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from: env.REMINDER_FROM, to: [r.email], subject, text }),
      }).catch(() => null);
      status = res?.ok ? 'sent' : 'not_sent';
      detail = res?.ok ? '' : `email provider error ${res?.status ?? 'network'}`;
    }
    const rec = await db.rpc('record_reminder', {
      p_user: r.user_id,
      p_local_day: r.local_day,
      p_due: r.due_count,
      p_overdue: r.overdue_count,
      p_status: status,
      p_detail: detail,
    });
    if (rec.error) throw new Error(`record_reminder failed: ${rec.error.message}`);
  }
  return due.length;
}

export async function scheduleTick(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  fetchImpl: Fetch = fetch,
): Promise<{ missed: number; reminders: number; calibrations: number; evidenceRequests: number }> {
  const swept = await db.rpc('sweep_observation_schedule');
  if (swept.error) throw new Error(`sweep_observation_schedule failed: ${swept.error.message}`);
  // Expired calibrations: the qualification item reopens (new runs pause) and affected
  // measurements are flagged (QA-047).
  const cal = await db.rpc('sweep_calibrations');
  if (cal.error) throw new Error(`sweep_calibrations failed: ${cal.error.message}`);
  // Evidence requests past their time limit: the run is flagged and an audit opened (QA-029).
  const req = await db.rpc('sweep_evidence_requests');
  if (req.error) throw new Error(`sweep_evidence_requests failed: ${req.error.message}`);
  const reminders = await sendReminders(db, env, fetchImpl);
  return {
    missed: Number(swept.data ?? 0),
    reminders,
    calibrations: Number(cal.data ?? 0),
    evidenceRequests: Number(req.data ?? 0),
  };
}
