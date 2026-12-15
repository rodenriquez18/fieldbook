import { getRequestConfig } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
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
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return 'UTC';
    const { data } = await supabase
      .from('memberships')
      .select('organizations ( kind, time_zone )')
      .eq('user_id', user.id)
      .eq('status', 'active');
    return pickTimeZone((data ?? []).flatMap((m) => (m.organizations ? [m.organizations] : [])));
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
