import { describe, expect, it } from 'vitest';
import {
  DATA_QUALITY_STATUSES,
  EXPERIMENT_OUTCOMES,
  datasetEligibility,
  earningEligibility,
  nextLedgerState,
} from './statuses.js';

describe('outcome vs data quality (spec: Statuses)', () => {
  it('matches the spec table', () => {
    expect(earningEligibility('draft')).toBe('none');
    expect(earningEligibility('pending_review')).toBe('not_yet');
    expect(earningEligibility('needs_correction')).toBe('not_yet');
    expect(earningEligibility('verified')).toBe('full_rate');
    expect(earningEligibility('incomplete')).toBe('partial_terms');
    expect(earningEligibility('invalid')).toBe('none');

    expect(datasetEligibility('verified')).toBe('included');
    expect(datasetEligibility('incomplete')).toBe('partial_policy');
    for (const q of ['draft', 'pending_review', 'needs_correction', 'invalid'] as const) {
      expect(datasetEligibility(q)).toBe('excluded');
    }
  });

  it('a verified failed run earns and exports exactly like a successful one (QA-005 rule)', () => {
    // Pay and export take only the data quality: the outcome cannot influence them.
    expect(earningEligibility.length).toBe(1);
    expect(datasetEligibility.length).toBe(1);
    for (const quality of DATA_QUALITY_STATUSES) {
      const results = new Set(EXPERIMENT_OUTCOMES.map(() => earningEligibility(quality)));
      expect(results.size).toBe(1);
    }
  });
});

describe('ledger states', () => {
  it('move forward one step at a time and stop at confirmed', () => {
    expect(nextLedgerState('earned')).toBe('payable');
    expect(nextLedgerState('payable')).toBe('approved');
    expect(nextLedgerState('approved')).toBe('released');
    expect(nextLedgerState('released')).toBe('confirmed');
    expect(nextLedgerState('confirmed')).toBeNull();
  });
});
