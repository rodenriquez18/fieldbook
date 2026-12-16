import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { JobHandler } from '../runner.js';

/**
 * evidence.ai_review (spec: Evidence capture > AI-assisted review). Claude looks at the photo's
 * 2,000 px display copy (for a video, three frames of its scrubbed copy) and returns structured flags. The model, the model that answered and the
 * prompt version are stored with every result. Claude flags; people decide: nothing waits on this
 * job, and when Claude is down or not configured the evidence is kept and reviewed by people (QA-012).
 */
export const MODEL = 'claude-opus-5-5';
export const PROMPT_VERSION = 'evidence-review/v1';
/** Video: the same questions, asked about three frames (start, middle, end) of the clip. */
export const VIDEO_PROMPT_VERSION = 'evidence-review-video/v1';

export const ReviewSchema = z.object({
  label_visible: z
    .boolean()
    .describe('A Fieldbook sample label (QR code and ID) is visible in the photo'),
  label_text: z.string().describe('The sample ID printed on the label, exactly as read, or empty'),
  label_matches: z
    .boolean()
    .nullable()
    .describe(
      'Whether the label text equals the expected sample ID; null when no label is readable',
    ),
  reference_card_present: z.boolean().describe('A grey or colour reference card is in the frame'),
  visible_changes: z
    .array(z.string())
    .describe(
      'Visible changes in the product, e.g. blistering, cracking, separation, colour shift, sediment, foam',
    ),
  image_problems: z
    .array(z.string())
    .describe(
      'Image problems, e.g. blur, glare, too dark, cropped, people or unrelated products in frame',
    ),
  summary: z.string().describe('One plain sentence describing what the photo shows'),
});
export type Review = z.infer<typeof ReviewSchema>;

/**
 * A live photo answering a random evidence request (spec: Detection and audit controls): the same
 * questions, plus the one-time code the operator holds in frame. A missing or different code flags
 * the run for the reviewer.
 */
export const LIVE_PROMPT_VERSION = 'live-photo-review/v1';
export const LiveReviewSchema = ReviewSchema.extend({
  code_text: z
    .string()
    .describe('The one-time code written or shown in the photo, exactly as read, or empty'),
  code_matches: z
    .boolean()
    .nullable()
    .describe(
      'Whether the code read equals the expected one-time code; null when none is readable',
    ),
});
export type LiveReview = z.infer<typeof LiveReviewSchema>;

const SYSTEM = [
  'You check evidence photos from a factory experiment for a data reviewer.',
  'Report only what you can see. Do not judge whether the experiment succeeded.',
  'Read the sample label exactly as printed. If you cannot read it, say so.',
  'People make every decision; your flags help them look in the right place.',
].join(' ');

type Recorder = (
  status: 'completed' | 'unavailable',
  modelVersion: string,
  result: Review | LiveReview | Record<string, never>,
  detail: string,
) => Promise<void>;

/** Ask Claude about one photo. Returns null when Claude declines (refusal). Throws on API errors. */
export async function reviewPhoto(
  client: Anthropic,
  jpeg: Uint8Array | readonly Uint8Array[],
  expectedSampleId: string | null,
  expectedCode: string | null = null,
): Promise<{ review: Review | LiveReview; modelVersion: string } | null> {
  const images = jpeg instanceof Uint8Array ? [jpeg] : jpeg;
  const video = images.length > 1;
  const schema = expectedCode ? LiveReviewSchema : ReviewSchema;
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((img) => ({
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: 'image/jpeg' as const,
              data: Buffer.from(img).toString('base64'),
            },
          })),
          ...(video
            ? [
                {
                  type: 'text' as const,
                  text: 'These are three frames (start, middle, end) of one short video. Answer about the video as a whole.',
                },
              ]
            : []),
          {
            type: 'text',
            text: expectedSampleId
              ? `Expected sample ID: ${expectedSampleId}`
              : 'No sample ID is expected for this photo.',
          },
          ...(expectedCode
            ? [
                {
                  type: 'text' as const,
                  text: `This is a live photo answering a spot check. The operator was asked to hold a one-time code in frame beside the label. Expected code: ${expectedCode}`,
                },
              ]
            : []),
        ],
      },
    ],
  });
  if (response.stop_reason === 'refusal') return null;
  if (!response.parsed_output) throw new Error('Claude returned no structured review');
  return { review: response.parsed_output, modelVersion: response.model };
}

export function aiReviewHandler(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv,
  client: Anthropic | null = env.ANTHROPIC_API_KEY
    ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
    : null,
): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.evidence_id ?? '');
    const liveCode = job.payload.live_code === true;
    let promptVersion = liveCode ? LIVE_PROMPT_VERSION : PROMPT_VERSION;
    const record: Recorder = async (status, modelVersion, result, detail) => {
      const r = await db.rpc('record_ai_review', {
        p_evidence: id,
        p_status: status,
        p_model: MODEL,
        p_model_version: modelVersion,
        p_prompt_version: promptVersion,
        p_result: result,
        p_detail: detail,
      });
      if (r.error) throw new Error(`record_ai_review failed: ${r.error.message}`);
    };
    if (!client) {
      await record('unavailable', '', {}, 'Claude is not configured for this environment');
      return;
    }
    const { data: e, error } = await db
      .from('evidence')
      .select('id, kind, samples ( code )')
      .eq('id', id)
      .single();
    if (error || !e) throw new Error(`evidence ${id} not found`);
    if (e.kind !== 'photo' && e.kind !== 'video') return;
    if (e.kind === 'video') promptVersion = VIDEO_PROMPT_VERSION;
    // The one-time code of the request this photo answered.
    let expectedCode: string | null = null;
    if (liveCode && e.kind === 'photo') {
      const q = await db
        .from('evidence_requests')
        .select('code')
        .eq('evidence_id', id)
        .maybeSingle();
      if (q.error) throw new Error(`evidence request lookup failed: ${q.error.message}`);
      expectedCode = (q.data as { code?: string } | null)?.code ?? null;
      if (!expectedCode) return;
    }
    const paths =
      e.kind === 'photo'
        ? [`${id}/display.jpg`]
        : [`${id}/frame_1.jpg`, `${id}/frame_2.jpg`, `${id}/frame_3.jpg`];
    const jpeg: Uint8Array[] = [];
    for (const path of paths) {
      const file = await db.storage.from('evidence-derivatives').download(path);
      if (file.error) throw new Error(`${path} not found: ${file.error.message}`);
      jpeg.push(new Uint8Array(await file.data.arrayBuffer()));
    }
    const sample = (e.samples as { code?: string } | null)?.code ?? null;
    try {
      const out = await reviewPhoto(client, jpeg, sample, expectedCode);
      if (!out) {
        await record('unavailable', '', {}, `Claude declined to review this ${String(e.kind)}`);
        return;
      }
      await record('completed', out.modelVersion, out.review, '');
    } catch (err) {
      // Retry while attempts remain; on the last one, record that no review ran so reviewers know
      // to look without it (QA-012). The evidence is never touched.
      if (job.attempts >= job.max_attempts) {
        const reason =
          err instanceof Anthropic.APIError
            ? `Claude API error ${err.status ?? ''}`.trim()
            : 'Claude review failed';
        await record('unavailable', '', {}, reason);
        return;
      }
      throw err;
    }
  };
}
