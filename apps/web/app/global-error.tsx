'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

/** Last-resort error page when the app shell itself fails (no translations or styles are loaded). */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '2.5rem 1rem', maxWidth: 640 }}>
        <h1>Something went wrong</h1>
        <p>
          Fieldbook could not load this page. Work saved on this device is kept and will send later.
        </p>
        <button type="button" onClick={() => reset()} style={{ minHeight: 48, padding: '0 20px' }}>
          Try again
        </button>
      </body>
    </html>
  );
}
