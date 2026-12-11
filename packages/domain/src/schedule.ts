import type { ObservationStatus } from './statuses.js';

/**
 * Observation status as shown to people (spec: Statuses > observation statuses). The database
 * stores only what happened (scheduled, submitted, verified...); upcoming, due, overdue and missed
 * follow from the clock and the window, so they are computed here, always from server times.
 */
export interface ScheduledSlot {
  readonly status:
    'scheduled' | 'submitted' | 'needs_correction' | 'verified' | 'missed' | 'not_applicable';
  readonly windowStart: Date | string | null;
  readonly windowEnd: Date | string | null;
  readonly lateUntil: Date | string | null;
}

function time(value: Date | string | null): number {
  if (value === null) return Number.NaN;
  return typeof value === 'string' ? Date.parse(value) : value.getTime();
}

export function observationDisplayStatus(slot: ScheduledSlot, now: Date): ObservationStatus {
  if (slot.status !== 'scheduled') return slot.status;
  const t = now.getTime();
  if (t < time(slot.windowStart)) return 'upcoming';
  if (t < time(slot.windowEnd)) return 'due';
  // Late submissions are accepted, flagged, up to the late limit (REQ-07).
  if (t < time(slot.lateUntil)) return 'overdue';
  return 'missed';
}

/** Whether a scheduled slot can take a submission now (otherwise: unscheduled, QA-034). */
export function canSubmitScheduled(slot: ScheduledSlot, now: Date): boolean {
  const s = observationDisplayStatus(slot, now);
  return s === 'due' || s === 'overdue' || slot.status === 'needs_correction';
}
