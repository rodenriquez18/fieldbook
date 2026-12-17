/**
 * Check-in times for long storage tests (Sam's protocol: 0, 3, 6, 9, 12, 18 and 24 months). The
 * schedule is kept in days after production; a month is a twelfth of a year (365/12 days), rounded
 * to the day, so 3 months is day 91, 12 months day 365 and 24 months day 730. Each check-in keeps
 * its own window.
 */
export const DAYS_PER_MONTH = 365 / 12;
export type OffsetUnit = 'days' | 'weeks' | 'months';

export function toDays(value: number, unit: OffsetUnit): number {
  if (unit === 'weeks') return Math.round(value * 7);
  if (unit === 'months') return Math.round(value * DAYS_PER_MONTH);
  return value;
}

/** The whole number of months a day offset stands for, when it is one (day 91 is 3 months). */
export function wholeMonths(days: number): number | null {
  if (days < 28) return null;
  const m = Math.round(days / DAYS_PER_MONTH);
  return m > 0 && Math.round(m * DAYS_PER_MONTH) === days ? m : null;
}
