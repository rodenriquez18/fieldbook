import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { Job } from '../queue.js';
import { aiReviewHandler, MODEL, PROMPT_VERSION } from './ai-review.js';

/** A database double: records rpc calls and serves one photo's row and display copy. */
function fakeDb() {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: null, error: null };
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: 'e1', kind: 'photo', samples: { code: 'FB-000-R001-S01' } },
            error: null,
          }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        download: async () => ({
          data: new Blob([new Uint8Array([0xff, 0xd8, 0xff])]),
          error: null,
        }),
      }),
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

const job = (attempts: number): Job =>
  ({
    id: 'j1',
    type: 'evidence.ai_review',
    payload: { evidence_id: 'e1' },
    attempts,
    max_attempts: 3,
    timeout_seconds: 120,
  }) as unknown as Job;

const ctx = (attempts: number) =>
  ({
    job: job(attempts),
    signal: new AbortController().signal,
    once: async () => undefined,
  }) as never;

function claude(parse: () => Promise<unknown>): Anthropic {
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
});
