import { SPEC_VERSION } from '@fieldbook/domain';

/**
 * M0-A placeholder. The real app shell, tokens and IBM Plex fonts arrive in M2
 * (design.md); this page only proves the workspace builds and serves.
 */
export default function HomePage() {
  return (
    <main>
      <h1>Fieldbook</h1>
      <p>Skeleton build. Implements specification v{SPEC_VERSION}.</p>
    </main>
  );
}
