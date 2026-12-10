import { getTranslations } from 'next-intl/server';
import { SPEC_VERSION } from '@fieldbook/domain';

/**
 * M0-A placeholder. The real app shell, tokens and IBM Plex fonts arrive in M2 (design.md).
 * All text comes from messages/en.json.
 */
export default async function HomePage() {
  const t = await getTranslations('Home');
  return (
    <main>
      <h1>{t('title')}</h1>
      <p>{t('skeleton', { version: SPEC_VERSION })}</p>
    </main>
  );
}
