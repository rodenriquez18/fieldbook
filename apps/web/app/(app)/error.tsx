'use client';

import * as Sentry from '@sentry/nextjs';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Error state for every app page (spec: Interface design > every screen has designed error
 * states). Says what happened in plain words, offers a retry, and reports the error (no personal
 * data: the Sentry setup scrubs events). Saved work on this device is never lost by an error here.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('States');
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <div role="alert" className="flex max-w-[640px] flex-col gap-4 px-4 py-10 md:px-8">
      <h1 className="text-page font-semibold">{t('errorTitle')}</h1>
      <p className="text-body">{t('errorBody')}</p>
      {error.digest && (
        <p className="font-mono text-caption text-ink-muted">
          {t('errorCode', { code: error.digest })}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => reset()}>
          {t('tryAgain')}
        </Button>
        <Button asChild variant="secondary">
          <Link prefetch={false} href="/today">
            {t('home')}
          </Link>
        </Button>
      </div>
    </div>
  );
}
