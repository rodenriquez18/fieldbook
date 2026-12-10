import * as Sentry from '@sentry/nextjs';
import { scrubEvent, SENTRY_NO_PERSONAL_DATA, withoutSessionTracking } from '@fieldbook/domain';

// Off unless NEXT_PUBLIC_SENTRY_DSN is set. No replays, no personal data.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  dataCollection: SENTRY_NO_PERSONAL_DATA,
  integrations: (defaults) => withoutSessionTracking(defaults),
  tracesSampleRate: 0,
  beforeSend: (event) => scrubEvent(event),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
