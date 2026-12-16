import { getRequestConfig } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { activeMemberships } from '@/lib/auth/memberships';
import { pickTimeZone } from '@/lib/time-zone';

/**
 * Interface text is externalised from day one (spec: Operator experience > languages). English
 * ships first; other locales are added as messages/<locale>.json when the first non-English
 * partner joins, with no code changes to components.
 */
export const DEFAULT_LOCALE = 'en';

/** Times are stored in UTC and shown in the signed-in user's organisation time zone (spec). */
async function displayTimeZone(): Promise<string> {
  try {
    const supabase = await createClient();
    // Verified locally from the session's signed token (no round trip to Supabase Auth).
    const { data: claims } = await supabase.auth.getClaims();
    const userId = claims?.claims.sub;
    if (!userId) return 'UTC';
    const memberships = await activeMemberships(userId);
    return pickTimeZone(memberships.flatMap((m) => (m.organizations ? [m.organizations] : [])));
  } catch {
    return 'UTC';
  }
}

export default getRequestConfig(async () => {
  const locale = DEFAULT_LOCALE;
  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    timeZone: await displayTimeZone(),
  };
});
