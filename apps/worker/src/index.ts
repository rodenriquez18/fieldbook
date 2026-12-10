import { parseAppEnvironment, SPEC_VERSION } from '@fieldbook/domain';
import { initWorkerSentry } from './sentry.js';

/**
 * Worker entry point. M0-A skeleton only: it validates its environment and
 * reports readiness. The job loop (claim with FOR UPDATE SKIP LOCKED, retries,
 * timeouts, dead letter) arrives in M1 per ADR 0002.
 */
export function describeWorker(env: NodeJS.ProcessEnv): string {
  const appEnv = parseAppEnvironment(env.APP_ENV);
  return `fieldbook-worker ready (env=${appEnv}, spec=${SPEC_VERSION})`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  initWorkerSentry(process.env);
  console.info(describeWorker(process.env));
}
