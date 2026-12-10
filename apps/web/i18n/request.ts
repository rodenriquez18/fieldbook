import { getRequestConfig } from 'next-intl/server';

/**
 * Interface text is externalised from day one (spec: Operator experience > languages). English
 * ships first; other locales are added as messages/<locale>.json when the first non-English
 * partner joins, with no code changes to components.
 */
export const DEFAULT_LOCALE = 'en';

export default getRequestConfig(async () => {
  const locale = DEFAULT_LOCALE;
  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    timeZone: 'UTC',
  };
});
