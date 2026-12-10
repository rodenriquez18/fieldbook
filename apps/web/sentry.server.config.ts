import * as Sentry from '@sentry/nextjs';
import { scrubEvent, SENTRY_NO_PERSONAL_DATA, withoutSessionTracking } from '@fieldbook/domain';

// Off unless SENTRY_DSN is set. No personal data: see scrubEvent.
const dsn = process.env.SENTRY_DSN;
Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: process.env.APP_ENV,
  dataCollection: SENTRY_NO_PERSONAL_DATA,
  integrations: (defaults) => withoutSessionTracking(defaults),
  tracesSampleRate: 0,
  beforeSend: (event) => scrubEvent(event),
  beforeBreadcrumb: (crumb) => (crumb.category === 'console' ? null : crumb),
});
