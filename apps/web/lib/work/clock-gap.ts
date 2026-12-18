/** Gaps under a minute are network and tap delays, not a wrong clock (ADR 0009). */
export const SHOWN_FROM_MS = 60_000;

/** "90 s", "4 min", "2 h 5 min": a clock gap in words a reviewer reads at a glance. */
export function gapText(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  if (s < 120) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 120) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}
