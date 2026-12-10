import * as Sentry from '@sentry/node';
import { scrubEvent, SENTRY_NO_PERSONAL_DATA, withoutSessionTracking } from '@fieldbook/domain';

/** Start error reporting for the worker. Off unless SENTRY_DSN is set; no personal data. */
export function initWorkerSentry(
  env: NodeJS.ProcessEnv,
  overrides: Pick<Sentry.NodeOptions, 'transport' | 'release'> = {},
): boolean {
  const dsn = env.SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: env.APP_ENV,
    dataCollection: SENTRY_NO_PERSONAL_DATA,
    integrations: (defaults) => withoutSessionTracking(defaults),
    integrations: (defaults) => withoutSessionTracking(defaults),
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    ...overrides,
  });
  return true;
}

export const captureWorkerError = (error: unknown): void => {
  Sentry.captureException(error);
};
