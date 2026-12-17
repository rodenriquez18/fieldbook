/**
 * Timed steps inside a run (ADR 0009): durations in whole seconds, shown the way an operator reads a
 * timer ("2 min 5 s"), and the label of a step.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} h`);
  if (m > 0) parts.push(`${m} min`);
  if (rest > 0 || parts.length === 0) parts.push(`${rest} s`);
  return parts.join(' ');
}

/** Seconds between two ISO times, or null when either is missing or they are out of order. */
export function elapsedSeconds(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const d = (Date.parse(end) - Date.parse(start)) / 1000;
  return Number.isFinite(d) && d >= 0 ? d : null;
}

export function stepLabel(step: { step_number: number; title: string }): string {
  return step.title ? `${step.step_number}. ${step.title}` : `${step.step_number}.`;
}

/** Whether the operator must record this step before production can be logged. */
export function stepNeedsRecord(step: {
  timed: boolean;
  variable_keys: readonly string[];
  photo_required?: boolean;
  video_required?: boolean;
}): boolean {
  return (
    step.timed ||
    step.variable_keys.length > 0 ||
    Boolean(step.photo_required) ||
    Boolean(step.video_required)
  );
}
