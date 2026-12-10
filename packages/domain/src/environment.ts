import { z } from 'zod';

/**
 * The three separate deployments (spec: "Payments" > environments; docs/environments.md).
 * `demo` holds synthetic data only.
 */
export const APP_ENVIRONMENTS = ['local', 'demo', 'staging', 'production'] as const;

export const appEnvironmentSchema = z.enum(APP_ENVIRONMENTS);

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

/**
 * Parse APP_ENV. Fails loudly on a missing or unknown value: running against
 * the wrong environment must never be a silent default.
 */
export function parseAppEnvironment(value: string | undefined): AppEnvironment {
  const result = appEnvironmentSchema.safeParse(value);
  if (!result.success) {
    throw new Error(
      `APP_ENV must be one of ${APP_ENVIRONMENTS.join(', ')}; got ${JSON.stringify(value)}`,
    );
  }
  return result.data;
}
