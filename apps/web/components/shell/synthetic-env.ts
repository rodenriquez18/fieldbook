/**
 * True where every record is synthetic, so the ribbon is shown on every screen. An unset
 * APP_ENV counts as synthetic: wrongly labelling real data "synthetic" is safer than the reverse.
 */
export function isSyntheticEnvironment(appEnv: string | undefined): boolean {
  return appEnv === undefined || appEnv === 'demo' || appEnv === 'local';
}
