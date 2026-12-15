import 'server-only';
import { headers } from 'next/headers';
import { trustedOrigin } from './origin';

/** The origin for links in emails: the one the browser used, if it is trusted (see trustedOrigin). */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  return trustedOrigin(
    { host: h.get('x-forwarded-host') ?? h.get('host'), proto: h.get('x-forwarded-proto') },
    process.env,
  );
}
