import { describe, expect, it } from 'vitest';
import { canSubmitScheduled, observationDisplayStatus } from './schedule.js';

const slot = {
  status: 'scheduled' as const,
  windowStart: '2026-12-10T16:00:00Z',
  windowEnd: '2026-12-12T16:00:00Z',
  lateUntil: '2026-12-14T16:00:00Z',
};
const at = (iso: string) => new Date(iso);

describe('observationDisplayStatus', () => {
  it.each([
    ['2026-12-10T15:59:59Z', 'upcoming'],
    ['2026-12-10T16:00:00Z', 'due'],
    ['2026-12-12T15:59:59Z', 'due'],
    ['2026-12-12T16:00:00Z', 'overdue'],
    ['2026-12-14T15:59:59Z', 'overdue'],
    ['2026-12-14T16:00:00Z', 'missed'],
  ])('at %s a scheduled slot is %s', (now, expected) => {
    expect(observationDisplayStatus(slot, at(now))).toBe(expected);
  });

  it('keeps recorded statuses whatever the clock says', () => {
    expect(
      observationDisplayStatus({ ...slot, status: 'submitted' }, at('2027-01-01T00:00:00Z')),
    ).toBe('submitted');
    expect(
      observationDisplayStatus({ ...slot, status: 'verified' }, at('2026-01-01T00:00:00Z')),
    ).toBe('verified');
  });
});

describe('canSubmitScheduled (QA-034)', () => {
  it('accepts due and late-but-within-limit submissions only', () => {
    expect(canSubmitScheduled(slot, at('2026-12-09T00:00:00Z'))).toBe(false);
    expect(canSubmitScheduled(slot, at('2026-12-11T00:00:00Z'))).toBe(true);
    expect(canSubmitScheduled(slot, at('2026-12-13T00:00:00Z'))).toBe(true);
    expect(canSubmitScheduled(slot, at('2026-12-15T00:00:00Z'))).toBe(false);
  });
});
