/**
 * Error reports must carry no personal data (spec: Architecture > monitoring; engineering.md:
 * "Sentry (web and worker), no personal data in error payloads"). This scrubber works on the
 * plain event objects Sentry passes to `beforeSend`, so it has no Sentry dependency.
 */

const REDACTED = '[redacted]';

/**
 * Sentry 11 `dataCollection` settings: collect no user info, cookies, headers, bodies or query
 * parameters. `scrubEvent` (used as `beforeSend`) is a second layer for anything else.
 */
export const SENTRY_NO_PERSONAL_DATA = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
};

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-forwarded-for',
  'x-real-ip',
  'apikey',
  'x-api-key',
  'x-supabase-auth',
]);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER = /\b(bearer\s+)[A-Za-z0-9._~+/=-]+/gi;
const SUPABASE_KEY = /\bsb_(secret|publishable)_[A-Za-z0-9_-]+/g;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(`(?<![\\d.])${OCTET}(?:\\.${OCTET}){3}(?![\\d.])`, 'g');
// Full form (8 groups) or compressed with '::'; never plain times like 14:32:10.
const H = '[0-9a-f]{1,4}';
const IPV6 = new RegExp(
  `(?<![0-9a-f:])(?:(?:${H}:){7}${H}|(?=[0-9a-f:]*[0-9a-f])(?:${H}(?::${H})*)?::(?:${H}(?::${H})*)?)(?![0-9a-f:])`,
  'gi',
);

/**
 * Sentry's release-health sessions are sent outside `beforeSend` and can carry the user's IP
 * address (found in CI, Dec 10, 2026). Fieldbook doesn't use release health, so these
 * integrations are removed everywhere.
 */
export const SENTRY_SESSION_INTEGRATIONS = ['ProcessSession', 'BrowserSession'] as const;

export function withoutSessionTracking<T extends { name: string }>(integrations: T[]): T[] {
  return integrations.filter(
    (i) => !(SENTRY_SESSION_INTEGRATIONS as readonly string[]).includes(i.name),
  );
}

/** Replace emails, bearer tokens, Supabase keys, JWTs and IP addresses inside free text. */
export function scrubText(text: string): string {
  return text
    .replace(EMAIL, REDACTED)
    .replace(BEARER, `$1${REDACTED}`)
    .replace(SUPABASE_KEY, REDACTED)
    .replace(JWT, REDACTED)
    .replace(IPV4, REDACTED)
    .replace(IPV6, REDACTED);
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function scrubDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        scrubDeep(v, depth + 1),
      ]),
    );
  }
  return value;
}

export interface ScrubbableEvent {
  user?: { id?: string | number; [k: string]: unknown } | undefined;
  request?:
    | {
        headers?: Record<string, string> | undefined;
        cookies?: unknown;
        data?: unknown;
        query_string?: unknown;
        [k: string]: unknown;
      }
    | undefined;
  [k: string]: unknown;
}

/**
 * Remove personal data from an error event: keep only an opaque user id, drop cookies, bodies
 * and query strings, redact sensitive headers, and scrub emails, tokens and keys from all text.
 */
export function scrubEvent<T extends object>(event: T): T {
  const out = scrubDeep(event) as ScrubbableEvent;
  if (out.user) {
    out.user = out.user.id === undefined ? undefined : { id: out.user.id };
  }
  if (out.request) {
    delete out.request.cookies;
    delete out.request.data;
    delete out.request.query_string;
    if (out.request.headers) {
      out.request.headers = Object.fromEntries(
        Object.entries(out.request.headers).map(([k, v]) => [
          k,
          SENSITIVE_HEADERS.has(k.toLowerCase()) ? REDACTED : v,
        ]),
      );
    }
  }
  return out as T;
}

export type { Json };
