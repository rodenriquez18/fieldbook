/**
 * Sortable tables (spec: Responsive behaviour, desktop: "Full tables: sticky header, right-aligned
 * numbers, monospaced IDs, sortable"; design.md: sorting is shown in the header). The sort lives in
 * the URL (`?sort=key` or `?sort=-key`), so it survives reloads and paging, and only listed keys
 * are accepted.
 */
export type Sort<K extends string> = { key: K; desc: boolean };

export function sortFrom<K extends string>(
  raw: string | string[] | undefined,
  keys: readonly K[],
  fallback: Sort<K>,
): Sort<K> {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v) return fallback;
  const desc = v.startsWith('-');
  const key = (desc ? v.slice(1) : v) as K;
  return keys.includes(key) ? { key, desc } : fallback;
}

/** The URL value for a sort. */
export function sortParam<K extends string>(s: Sort<K>): string {
  return `${s.desc ? '-' : ''}${s.key}`;
}

/** Clicking a header sorts by it ascending, or flips it if it is already the sort. */
export function nextSort<K extends string>(current: Sort<K>, key: K): Sort<K> {
  return { key, desc: current.key === key ? !current.desc : false };
}

/** Sort rows in memory by one key's value; nulls last; stable. */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: Sort<K>,
  value: (row: T, key: K) => string | number | null | undefined,
): T[] {
  const dir = sort.desc ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i, v: value(row, sort.key) ?? null }))
    .sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      const c =
        typeof a.v === 'number' && typeof b.v === 'number'
          ? a.v - b.v
          : String(a.v).localeCompare(String(b.v), 'en', { numeric: true });
      return c === 0 ? a.i - b.i : c * dir;
    })
    .map((x) => x.row);
}
