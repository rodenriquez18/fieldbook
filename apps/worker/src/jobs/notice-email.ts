import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobHandler } from '../runner.js';
import { formatAmount } from './notify.js';
import type { Fetch } from './schedule.js';

/**
 * notify.email (spec: Payments > step 7, manufacturer notified). Emails the company owners about a
 * notice, for example a released payment, with the amount, the program code and a sign-in link to
 * confirm receipt or say it hasn't arrived (QA-067). Sent through Resend when RESEND_API_KEY,
 * REMINDER_FROM and APP_URL are set; otherwise skipped (the in-app notice is always there).
 */
export interface NoticeEmail {
  readonly kind: string;
  readonly organization: string;
  readonly program: string | null;
  readonly amount_minor: number | null;
  readonly currency: string | null;
  readonly emails: readonly string[];
}

export function noticeText(
  n: NoticeEmail,
  appUrl: string,
): { subject: string; text: string } | null {
  if (n.kind !== 'payment_released' || n.amount_minor === null || !n.currency) return null;
  const amount = formatAmount(n.amount_minor, n.currency);
  return {
    subject: `Fieldbook: payment released (${amount})`,
    text: [
      `A payment of ${amount} for Program ${n.program ?? ''} has been released to ${n.organization}.`,
      'Please confirm in Fieldbook when it arrives, or tell us if it has not.',
      '',
      `Open Fieldbook: ${appUrl.replace(/\/$/, '')}/company/payments`,
    ].join('\n'),
  };
}

export function noticeEmailHandler(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  fetchImpl: Fetch = fetch,
): JobHandler {
  return async ({ job, once }) => {
    const id = String(job.payload.notice_id ?? '');
    const got = await db.rpc('notice_to_email', { p_notice: id });
    if (got.error || !got.data) throw new Error(`notice ${id} not found`);
    const n = got.data as NoticeEmail;
    const message = noticeText(n, env.APP_URL ?? '');
    if (!message || n.emails.length === 0) return;
    if (!env.RESEND_API_KEY || !env.REMINDER_FROM || !env.APP_URL) return;
    await once(`email:${id}`, async () => {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY ?? ''}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from: env.REMINDER_FROM, to: n.emails, ...message }),
      });
      if (!res.ok) throw new Error(`email provider error ${res.status}`);
    });
  };
}
