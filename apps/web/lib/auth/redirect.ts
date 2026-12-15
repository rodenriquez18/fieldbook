/**
 * Where to send someone after sign-in. Only same-site paths are allowed, so a crafted link can
 * never bounce a user to another site (open redirect).
 */
export function safeNextPath(next: string | null | undefined, fallback = '/today'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return fallback;
  if (/[\r\n\t]/.test(next)) return fallback;
  try {
    const parsed = new URL(next, 'http://fieldbook.invalid');
    if (parsed.origin !== 'http://fieldbook.invalid') return fallback;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
  }
}

/** Paths reachable without signing in. */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === '/sign-in' ||
    pathname === '/invite/problem' ||
    pathname.startsWith('/auth/') ||
    pathname === '/design-system' ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/icons/') ||
    // Buyer download links (spec: Delivery): buyers never sign in; the token is the check.
    pathname.startsWith('/d/')
  );
}
