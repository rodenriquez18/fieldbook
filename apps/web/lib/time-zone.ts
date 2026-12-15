/**
 * The time zone dates are shown in (spec: Architecture: "Times are stored in UTC and shown in each
 * organisation's time zone"). Prefers the zone of the user's first manufacturer or expert-partner
 * organisation (the people doing time-bound work), then any organisation; anything invalid falls
 * back to UTC.
 */
export function isValidTimeZone(zone: string | null | undefined): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function pickTimeZone(orgs: readonly { kind: string; time_zone: string | null }[]): string {
  const ordered = [...orgs].sort(
    (a, b) => Number(a.kind === 'datafield') - Number(b.kind === 'datafield'),
  );
  return ordered.map((o) => o.time_zone).find(isValidTimeZone) ?? 'UTC';
}
