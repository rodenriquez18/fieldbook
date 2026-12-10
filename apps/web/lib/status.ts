import type { DataQualityStatus, ExperimentOutcome } from '@fieldbook/domain';

/**
 * Status → visual tone (design.md section 4 > Badges; spec: Interface design > rules).
 * - Experiment outcomes ALWAYS use the neutral `info` tone. A Failed experiment is valid data.
 * - `bad` (red) is reserved for data-quality problems, safety and destructive actions.
 * Labels come from messages (Status.*); colour is never the only signal.
 */
export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'bad' | 'synthetic';

export const QUALITY_TONE: Record<DataQualityStatus, Tone> = {
  draft: 'neutral',
  pending_review: 'info',
  needs_correction: 'warn',
  verified: 'ok',
  incomplete: 'warn',
  invalid: 'bad',
};

export const OUTCOME_TONE: Record<ExperimentOutcome, Tone> = {
  successful: 'info',
  partially_successful: 'info',
  failed: 'info',
  aborted_for_safety: 'info',
  inconclusive: 'info',
};

export type SubmissionState =
  'draft' | 'saved_on_device' | 'sending' | 'received' | 'needs_correction';

export const SUBMISSION_TONE: Record<SubmissionState, Tone> = {
  draft: 'neutral',
  saved_on_device: 'warn',
  sending: 'info',
  received: 'ok',
  needs_correction: 'warn',
};

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-surface-sunken text-ink border-rule-strong',
  info: 'bg-info-tint text-info border-info',
  ok: 'bg-ok-tint text-ok border-ok',
  warn: 'bg-warn-tint text-warn border-warn',
  bad: 'bg-bad-tint text-bad border-bad',
  synthetic: 'bg-synthetic-tint text-synthetic border-synthetic',
};
