import { describe, expect, it } from 'vitest';
import {
  canSubmitScheduled,
  observationDisplayStatus,
  summariseObservations,
  type ScheduledSlot,
} from './schedule.js';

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

describe('summariseObservations (progress checklist)', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const slot = (status: ScheduledSlot['status'], start: string, end: string, late: string) => ({
    status,
    windowStart: start,
    windowEnd: end,
    lateUntil: late,
  });
  it('counts each check-in once, by checklist status', () => {
    const p = summariseObservations(
      [
        slot('verified', '2026-12-01', '2026-12-02', '2026-12-04'),
        slot('submitted', '2026-12-05', '2026-12-06', '2026-12-08'),
        slot('scheduled', '2026-12-14', '2026-12-15', '2026-12-17'), // due
        slot('scheduled', '2026-12-12', '2026-12-13', '2026-12-15'), // overdue
        slot('scheduled', '2026-12-20', '2026-12-21', '2026-12-23'), // upcoming
        slot('missed', '2026-12-01', '2026-12-02', '2026-12-04'),
        slot('not_applicable', '2026-12-20', '2026-12-21', '2026-12-23'),
        slot('needs_correction', '2026-12-10', '2026-12-11', '2026-12-13'),
      ],
      now,
    );
    expect(p.total).toBe(8);
    expect(p.counts).toEqual({
      done: 2,
      due: 1,
      upcoming: 1,
      overdue: 1,
      needs_correction: 1,
      missed: 1,
      not_applicable: 1,
    });
    // Not applicable check-ins don't count against progress: 2 done of 7.
    expect(p.share).toBeCloseTo(2 / 7);
  });

  it('treats a scheduled check-in past its late limit as missed even before the sweep runs', () => {
    const p = summariseObservations(
      [slot('scheduled', '2026-12-01', '2026-12-02', '2026-12-04')],
      now,
    );
    expect(p.counts.missed).toBe(1);
  });

  it('reports no progress for no check-ins', () => {
    expect(summariseObservations([], now).share).toBe(0);
  });
});
