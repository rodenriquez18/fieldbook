/**
 * Which origin links in emails may point at (M14 security review: Host-header injection). A host
 * is trusted only if it is local, or one Vercel itself reports for this deployment (production,
 * branch or deployment URL), or the configured APP_URL. Anything else falls back to APP_URL, or to
 * the production URL, so a forged Host header can never put another site in a sign-in email.
 */
export function trustedOrigin(
  forwarded: { host: string | null; proto: string | null },
  env: Record<string, string | undefined>,
): string {
  const host = forwarded.host?.split(',')[0]?.trim().toLowerCase() ?? '';
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const appUrl = env.APP_URL ? new URL(env.APP_URL) : null;
  const trusted = [
    appUrl?.host,
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter((h): h is string => Boolean(h))
    .map((h) => h.toLowerCase());
  if (local) return `${forwarded.proto === 'https' ? 'https' : 'http'}://${host}`;
  if (host && trusted.includes(host)) return `https://${host}`;
  if (appUrl) return appUrl.origin;
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  // Nothing configured at all (a bare local or CI build): only a well-formed host is used.
  if (/^[a-z0-9.-]+(:\d+)?$/.test(host))
    return `${forwarded.proto === 'http' ? 'http' : 'https'}://${host}`;
  throw new Error('cannot determine a trusted origin');
}
