import { describe, expect, it } from 'vitest';
import { DATA_QUALITY_STATUSES, EXPERIMENT_OUTCOMES } from '@fieldbook/domain';
import { OUTCOME_TONE, QUALITY_TONE } from './status';

describe('status tones (design.md > meaning rules)', () => {
  it('shows every experiment outcome, including Failed, in the neutral info style', () => {
    for (const o of EXPERIMENT_OUTCOMES) expect(OUTCOME_TONE[o]).toBe('info');
  });

  it('reserves red for invalid data only among data-quality statuses', () => {
    const red = DATA_QUALITY_STATUSES.filter((q) => QUALITY_TONE[q] === 'bad');
    expect(red).toEqual(['invalid']);
    expect(QUALITY_TONE.verified).toBe('ok');
    expect(QUALITY_TONE.needs_correction).toBe('warn');
  });
});
