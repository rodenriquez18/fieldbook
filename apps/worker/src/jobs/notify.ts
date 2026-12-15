import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobHandler } from '../runner.js';
import type { Fetch } from './schedule.js';

/**
 * notify.slack (spec: Payments > Notifications and payment workflow). Posts one notification to
 * Slack with the bot token, which can post but not read. Messages carry codes, counts, the amount
 * on the payments channel, and a link to a page that needs a Fieldbook login and the right role:
 * never photos, measurements, objectives, rates or personal data (QA-063). Nothing is ever read
 * back from Slack, so nothing can be approved from it (QA-065). A Slack outage makes the job fail
 * and retry with backoff; work in Fieldbook continues, and a notification is posted once (QA-064).
 * Synthetic programs post only to the demo channel (QA-068). One thread per run.
 */
export interface Notification {
  readonly id: string;
  readonly channel: 'review' | 'payments' | 'demo';
  readonly event: string;
  readonly payload: {
    manufacturer?: string;
    program?: string;
    run?: string;
    sample?: string;
    flags?: number;
    decision?: string;
    amount_minor?: number;
    currency?: string;
    safety_stop?: boolean;
    submissions?: number;
    awaiting_review?: number;
  };
  readonly link_path: string;
  readonly status: 'pending' | 'sent' | 'not_configured';
  readonly thread_channel: string | null;
  readonly thread_ts: string | null;
}

const EVENTS: Record<string, string> = {
  production_logged: 'production log submitted',
  check_in: 'check-in submitted',
  unscheduled_check: 'unscheduled check submitted',
  incident: 'incident reported',
  correction: 'correction submitted',
  review_decision: 'data review decision',
  expert_decision: 'expert decision',
  dispute_opened: 'rejection disputed',
  evidence_request_expired: 'evidence request expired unanswered',
  payment_approved: 'payment approved',
  archive_refused: 'archive refused, nothing deleted',
  archive_delete_failed: 'archive deletion failed, original kept',
  daily_digest: 'daily digest',
};

const DECISIONS: Record<string, string> = {
  verified: 'Verified',
  needs_correction: 'Needs correction',
  invalid: 'Invalid',
};

/** Minor units to a plain amount, e.g. 150000 USD -> "1,500.00 USD" (2 decimals; JPY has 0). */
export function formatAmount(minor: number, currency: string): string {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  const value = minor / 10 ** digits;
  return `${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${currency}`;
}

/** The message text: built only from the allowed fields, never from free text (QA-063). */
export function slackText(n: Notification, appUrl: string): string {
  const p = n.payload;
  const where = [p.manufacturer, p.program && `Program ${p.program}`, p.run, p.sample]
    .filter(Boolean)
    .join(' · ');
  const parts = [`${where}: ${EVENTS[n.event] ?? n.event.replaceAll('_', ' ')}`];
  if (p.decision) parts.push(DECISIONS[p.decision] ?? p.decision);
  if (p.safety_stop) parts.push('safety stop');
  if (n.channel === 'payments' && p.amount_minor !== undefined && p.currency)
    parts.push(formatAmount(p.amount_minor, p.currency));
  if (p.flags !== undefined) parts.push(`${p.flags} ${p.flags === 1 ? 'flag' : 'flags'}`);
  if (p.submissions !== undefined)
    parts.push(
      `${p.submissions} ${p.submissions === 1 ? 'submission' : 'submissions'} in the last 24 hours`,
    );
  if (p.awaiting_review !== undefined) parts.push(`${p.awaiting_review} waiting for review`);
  return `${parts.join(' · ')}\nOpen in Fieldbook (sign-in required): ${appUrl.replace(/\/$/, '')}${n.link_path}`;
}

/**
 * The optional daily digest (spec: "an optional daily digest"): queued once a day, at or after
 * SLACK_DIGEST_HOUR_UTC (default 7), only when SLACK_DAILY_DIGEST is on. The database makes it
 * once per program per UTC day, so repeated ticks are harmless.
 */
export function digestDue(env: NodeJS.ProcessEnv, now: Date = new Date()): boolean {
  if (!/^(1|true|on|yes)$/i.test(env.SLACK_DAILY_DIGEST ?? '')) return false;
  const hour = Number(env.SLACK_DIGEST_HOUR_UTC ?? 7);
  return now.getUTCHours() >= (Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 7);
}

export async function digestTick(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  now: Date = new Date(),
): Promise<number> {
  if (!digestDue(env, now)) return 0;
  const { data, error } = await db.rpc('queue_daily_digest');
  if (error) throw new Error(`queue_daily_digest failed: ${error.message}`);
  return Number(data ?? 0);
}

export function channelFor(n: Notification, env: NodeJS.ProcessEnv): string {
  if (n.channel === 'demo') return env.SLACK_CHANNEL_DEMO || '#fieldbook-demo';
  if (n.channel === 'payments') return env.SLACK_CHANNEL_PAYMENTS || '#fieldbook-payments';
  return env.SLACK_CHANNEL_REVIEW || '#fieldbook-review';
}

export function notifyHandler(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  fetchImpl: Fetch = fetch,
): JobHandler {
  return async ({ job, once }) => {
    const id = String(job.payload.notification_id ?? '');
    const got = await db.rpc('notification_to_post', { p_notification: id });
    if (got.error || !got.data) throw new Error(`notification ${id} not found`);
    const n = got.data as Notification;
    if (n.status === 'sent') return;
    const record = async (status: 'sent' | 'not_configured', channel?: string, ts?: string) => {
      const r = await db.rpc('record_notification', {
        p_notification: id,
        p_status: status,
        p_slack_channel: channel ?? null,
        p_slack_ts: ts ?? null,
      });
      if (r.error) throw new Error(`record_notification failed: ${r.error.message}`);
    };
    if (!env.SLACK_BOT_TOKEN || !env.APP_URL) {
      await record('not_configured');
      return;
    }
    // Replies go to the run's thread when it started in the same channel.
    const channel = channelFor(n, env);
    const thread =
      n.thread_ts && n.thread_channel ? { channel: n.thread_channel, ts: n.thread_ts } : null;
    let posted: { channel: string; ts: string } | null = null;
    await once(`slack.post:${id}`, async () => {
      const res = await fetchImpl('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.SLACK_BOT_TOKEN ?? ''}`,
          'content-type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({
          channel: thread?.channel ?? channel,
          text: slackText(n, env.APP_URL ?? ''),
          ...(thread ? { thread_ts: thread.ts } : {}),
          unfurl_links: false,
          unfurl_media: false,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        channel?: string;
        ts?: string;
      } | null;
      // Rate limits, outages and other errors fail the job; the queue retries with backoff.
      if (!res.ok || !body?.ok || !body.ts)
        throw new Error(`slack post failed: ${res.status} ${body?.error ?? 'no response'}`);
      posted = { channel: body.channel ?? channel, ts: body.ts };
      await record('sent', posted.channel, posted.ts);
    });
  };
}
