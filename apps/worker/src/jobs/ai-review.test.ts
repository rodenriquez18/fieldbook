import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { Job } from '../queue.js';
import {
  aiReviewHandler,
  LIVE_PROMPT_VERSION,
  MODEL,
  PROMPT_VERSION,
  VIDEO_PROMPT_VERSION,
} from './ai-review.js';

/** A database double: records rpc calls and serves one photo's row and display copy. */
function fakeDb(kind: 'photo' | 'video' = 'photo') {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const downloads: string[] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: null, error: null };
    },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'e1', kind, samples: { code: 'FB-000-R001-S01' } },
            error: null,
          }),
          // The random evidence request a live photo answered.
          maybeSingle: async () => ({
            data: table === 'evidence_requests' ? { code: 'K7Q2ZX' } : null,
            error: null,
          }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        download: async (path: string) => {
          downloads.push(path);
          return { data: new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), error: null };
        },
      }),
    },
  };
  return { db: db as unknown as SupabaseClient, calls, downloads };
}

const job = (attempts: number, live = false): Job =>
  ({
    id: 'j1',
    type: 'evidence.ai_review',
    payload: { evidence_id: 'e1', ...(live ? { live_code: true } : {}) },
    attempts,
    max_attempts: 3,
    timeout_seconds: 120,
  }) as unknown as Job;

const ctx = (attempts: number, live = false) =>
  ({
    job: job(attempts, live),
    signal: new AbortController().signal,
    once: async () => undefined,
  }) as never;

function claude(parse: (...args: unknown[]) => Promise<unknown>): Anthropic {
  return { beta: { messages: { parse } } } as unknown as Anthropic;
}

describe('evidence.ai_review (QA-012)', () => {
  it('records "unavailable" without calling anyone when Claude is not configured', async () => {
    const { db, calls } = fakeDb();
    await aiReviewHandler(db, {}, null)(ctx(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toMatchObject({
      p_status: 'unavailable',
      p_model: MODEL,
      p_prompt_version: PROMPT_VERSION,
    });
  });

  it('retries while attempts remain when the provider is down', async () => {
    const { db, calls } = fakeDb();
    const down = claude(async () => {
      throw new Anthropic.APIConnectionError({ message: 'connection refused' });
    });
    await expect(aiReviewHandler(db, {}, down)(ctx(1))).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('on the last attempt records that no review ran, so people review without it', async () => {
    const { db, calls } = fakeDb();
    const down = claude(async () => {
      throw new Anthropic.APIConnectionError({ message: 'connection refused' });
    });
    await aiReviewHandler(db, {}, down)(ctx(3));
    expect(calls[0]?.args).toMatchObject({ p_status: 'unavailable', p_detail: 'Claude API error' });
  });

  it('stores a completed review with the model that answered', async () => {
    const { db, calls } = fakeDb();
    const review = {
      label_visible: true,
      label_text: 'FB-000-R001-S01',
      label_matches: true,
      reference_card_present: false,
      visible_changes: ['blistering'],
      image_problems: [],
      summary: 'A coated panel with small blisters.',
    };
    const ok = claude(async () => ({
      stop_reason: 'end_turn',
      parsed_output: review,
      model: MODEL,
    }));
    await aiReviewHandler(db, {}, ok)(ctx(1));
    expect(calls[0]?.args).toMatchObject({
      p_status: 'completed',
      p_model: MODEL,
      p_model_version: MODEL,
      p_result: review,
    });
  });

  it('records a refusal as unavailable rather than retrying', async () => {
    const { db, calls } = fakeDb();
    const refused = claude(async () => ({
      stop_reason: 'refusal',
      parsed_output: null,
      model: MODEL,
    }));
    await aiReviewHandler(db, {}, refused)(ctx(1));
    expect(calls[0]?.args).toMatchObject({
      p_status: 'unavailable',
      p_detail: 'Claude declined to review this photo',
    });
  });

  it('checks a video on its three frames, with its own prompt version', async () => {
    const { db, calls, downloads } = fakeDb('video');
    let sent: { content: { type: string; text?: string }[] }[] = [];
    const review = {
      label_visible: true,
      label_text: 'FB-000-R001-S01',
      label_matches: true,
      reference_card_present: true,
      visible_changes: [],
      image_problems: [],
      summary: 'A panel turned slowly in front of the camera.',
    };
    const ok = claude(async (...args: unknown[]) => {
      sent = (args[0] as { messages: typeof sent }).messages;
      return { stop_reason: 'end_turn', parsed_output: review, model: MODEL };
    });
    await aiReviewHandler(db, {}, ok)(ctx(1));
    expect(downloads).toEqual(['e1/frame_1.jpg', 'e1/frame_2.jpg', 'e1/frame_3.jpg']);
    const content = sent[0]?.content ?? [];
    expect(content.filter((c) => c.type === 'image')).toHaveLength(3);
    expect(content.some((c) => c.text?.includes('three frames'))).toBe(true);
    expect(calls[0]?.args).toMatchObject({
      p_status: 'completed',
      p_prompt_version: VIDEO_PROMPT_VERSION,
      p_result: review,
    });
  });

  it('reads the one-time code in a live photo, under its own prompt version', async () => {
    const { db, calls } = fakeDb('photo');
    let sent: { content: { type: string; text?: string }[] }[] = [];
    const review = {
      label_visible: true,
      label_text: 'FB-000-R001-S01',
      label_matches: true,
      reference_card_present: true,
      visible_changes: [],
      image_problems: [],
      summary: 'A panel with its label and a paper showing a code.',
      code_text: 'K7Q2ZB',
      code_matches: false,
    };
    const ok = claude(async (...args: unknown[]) => {
      sent = (args[0] as { messages: typeof sent }).messages;
      return { stop_reason: 'end_turn', parsed_output: review, model: MODEL };
    });
    await aiReviewHandler(db, {}, ok)(ctx(1, true));
    expect(sent[0]?.content.some((c) => c.text?.includes('Expected code: K7Q2ZX'))).toBe(true);
    expect(calls[0]?.args).toMatchObject({
      p_status: 'completed',
      p_prompt_version: LIVE_PROMPT_VERSION,
      p_result: { code_text: 'K7Q2ZB', code_matches: false },
    });
  });

  it('records a live check as unavailable when Claude is not configured', async () => {
    const { db, calls } = fakeDb('photo');
    await aiReviewHandler(db, {}, null)(ctx(1, true));
    expect(calls[0]?.args).toMatchObject({
      p_status: 'unavailable',
      p_prompt_version: LIVE_PROMPT_VERSION,
    });
  });
});
