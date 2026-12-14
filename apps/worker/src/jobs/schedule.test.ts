import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { reminderText, scheduleTick, type Reminder } from './schedule.js';

const reminder: Reminder = {
  user_id: 'u1',
  email: 'operator@mfr-001.example.test',
  local_day: '2026-12-14',
  due_count: 2,
  overdue_count: 1,
};

function fakeDb(due: Reminder[]) {
  const calls: { fn: string; args?: Record<string, unknown> }[] = [];
  const db = {
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      calls.push(args === undefined ? { fn } : { fn, args });
      if (fn === 'sweep_observation_schedule') return { data: 3, error: null };
      if (fn === 'sweep_calibrations') return { data: 1, error: null };
      if (fn === 'sweep_evidence_requests') return { data: 2, error: null };
      if (fn === 'due_reminders') return { data: due, error: null };
      return { data: null, error: null };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

describe('schedule tick', () => {
  it('sweeps missed observations, then records a reminder as not sent when email is not set up', async () => {
    const { db, calls } = fakeDb([reminder]);
    const out = await scheduleTick(db, {});
    expect(out).toEqual({ missed: 3, reminders: 1, calibrations: 1, evidenceRequests: 2 });
    expect(calls.map((c) => c.fn)).toEqual([
      'sweep_observation_schedule',
      'sweep_calibrations',
      'sweep_evidence_requests',
      'due_reminders',
      'record_reminder',
    ]);
    expect(calls[4]?.args).toMatchObject({
      p_status: 'not_sent',
      p_detail: 'email not configured',
    });
  });

  it('sends through the email provider when configured and records it as sent', async () => {
    const { db, calls } = fakeDb([reminder]);
    const sent: { url: string; body: string }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      sent.push({ url, body: String(init.body) });
      return new Response('{}', { status: 200 });
    };
    await scheduleTick(
      db,
      {
        RESEND_API_KEY: 'test-key',
        REMINDER_FROM: 'fieldbook@example.test',
        APP_URL: 'https://app.example.test',
      },
      fetchImpl,
    );
    expect(sent[0]?.url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(sent[0]?.body ?? '{}')).toMatchObject({ to: [reminder.email] });
    expect(calls[4]?.args).toMatchObject({ p_status: 'sent' });
  });

  it('records a provider failure without stopping the tick', async () => {
    const { db, calls } = fakeDb([reminder]);
    const fetchImpl = async () => new Response('', { status: 503 });
    await scheduleTick(
      db,
      { RESEND_API_KEY: 'k', REMINDER_FROM: 'f@example.test', APP_URL: 'https://a.example.test' },
      fetchImpl,
    );
    expect(calls[4]?.args).toMatchObject({
      p_status: 'not_sent',
      p_detail: 'email provider error 503',
    });
  });

  it('writes counts and a sign-in link only, never results or program details', () => {
    const { subject, text } = reminderText(reminder, 'https://app.example.test/');
    expect(subject).toBe('Fieldbook: 2 due today, 1 overdue');
    expect(text).toContain('https://app.example.test/today');
  });
});
