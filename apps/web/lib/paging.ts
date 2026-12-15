/** Rows per page in long lists (spec: Storage and retention > Performance: lists are paged). */
export const PAGE_SIZE = 50;

/** The 1-based page number from a `?page=` search param; anything invalid means page 1. */
export function pageFrom(raw: string | string[] | undefined): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}
