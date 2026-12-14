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

/** Checklist statuses (spec: Guidelines and progress checklist). */
export type ChecklistStatus =
  'done' | 'due' | 'upcoming' | 'overdue' | 'needs_correction' | 'missed' | 'not_applicable';

export interface ObservationProgress {
  readonly total: number;
  readonly counts: Readonly<Record<ChecklistStatus, number>>;
  /** Share of check-ins that are done, ignoring not-applicable ones (0..1). */
  readonly share: number;
}

/** Count a set of scheduled check-ins by checklist status, as of `now`. */
export function summariseObservations(
  slots: readonly ScheduledSlot[],
  now: Date,
): ObservationProgress {
  const counts: Record<ChecklistStatus, number> = {
    done: 0,
    due: 0,
    upcoming: 0,
    overdue: 0,
    needs_correction: 0,
    missed: 0,
    not_applicable: 0,
  };
  for (const slot of slots) {
    const s = observationDisplayStatus(slot, now);
    const key: ChecklistStatus = s === 'submitted' || s === 'verified' ? 'done' : s;
    counts[key] += 1;
  }
  const counted = slots.length - counts.not_applicable;
  return { total: slots.length, counts, share: counted === 0 ? 0 : counts.done / counted };
}
