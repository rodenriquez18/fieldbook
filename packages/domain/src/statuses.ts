import { z } from 'zod';

/**
 * Two independent statuses per run (spec: Statuses: outcome vs. data quality).
 * Earnings and export depend only on data quality, never on the experiment outcome.
 */

export const EXPERIMENT_OUTCOMES = [
  'successful',
  'partially_successful',
  'failed',
  'aborted_for_safety',
  'inconclusive',
] as const;
export const experimentOutcomeSchema = z.enum(EXPERIMENT_OUTCOMES);
export type ExperimentOutcome = z.infer<typeof experimentOutcomeSchema>;

export const DATA_QUALITY_STATUSES = [
  'draft',
  'pending_review',
  'needs_correction',
  'verified',
  'incomplete',
  'invalid',
] as const;
export const dataQualityStatusSchema = z.enum(DATA_QUALITY_STATUSES);
export type DataQualityStatus = z.infer<typeof dataQualityStatusSchema>;

/** "Earns?" column of the spec's data quality table. */
export type EarningEligibility = 'full_rate' | 'partial_terms' | 'not_yet' | 'none';

/** "In dataset?" column of the spec's data quality table. */
export type DatasetEligibility = 'included' | 'partial_policy' | 'excluded';

const EARNINGS: Record<DataQualityStatus, EarningEligibility> = {
  draft: 'none',
  pending_review: 'not_yet',
  needs_correction: 'not_yet',
  verified: 'full_rate',
  incomplete: 'partial_terms',
  invalid: 'none',
};

const DATASET: Record<DataQualityStatus, DatasetEligibility> = {
  draft: 'excluded',
  pending_review: 'excluded',
  needs_correction: 'excluded',
  verified: 'included',
  incomplete: 'partial_policy',
  invalid: 'excluded',
};

/**
 * Whether a run earns. Deliberately takes **no outcome argument**: a verified failed,
 * inconclusive or safety-aborted run earns exactly like a successful one.
 */
export function earningEligibility(quality: DataQualityStatus): EarningEligibility {
  return EARNINGS[quality];
}

/** Whether a run goes into a dataset release. Also independent of the outcome. */
export function datasetEligibility(quality: DataQualityStatus): DatasetEligibility {
  return DATASET[quality];
}

/** Observation statuses (spec: Statuses > observation statuses). */
export const OBSERVATION_STATUSES = [
  'upcoming',
  'due',
  'overdue',
  'submitted',
  'needs_correction',
  'verified',
  'missed',
  'not_applicable',
] as const;
export const observationStatusSchema = z.enum(OBSERVATION_STATUSES);
export type ObservationStatus = z.infer<typeof observationStatusSchema>;

/** Ledger states (spec: Payments > ledger states). Forward order only; corrections are new entries. */
export const LEDGER_STATES = ['earned', 'payable', 'approved', 'released', 'confirmed'] as const;
export const ledgerStateSchema = z.enum(LEDGER_STATES);
export type LedgerState = z.infer<typeof ledgerStateSchema>;

/** The single next state, or null after `confirmed`. Disputes and reversals are separate entries (M11). */
export function nextLedgerState(state: LedgerState): LedgerState | null {
  const i = LEDGER_STATES.indexOf(state);
  return LEDGER_STATES[i + 1] ?? null;
}
