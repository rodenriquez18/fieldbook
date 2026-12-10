/**
 * @fieldbook/domain: the single validation and business-rule module shared by
 * the browser, the server and the worker (spec: "Architecture", design rules).
 *
 * Business rules (statuses, money, scheduling, IDs) land here from M1 onwards,
 * as pure, unit-tested functions.
 */
export { APP_ENVIRONMENTS, appEnvironmentSchema, parseAppEnvironment } from './environment.js';
export type { AppEnvironment } from './environment.js';
export { SPEC_VERSION } from './spec.js';
