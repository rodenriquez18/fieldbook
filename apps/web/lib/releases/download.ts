import 'server-only';
import { createHash } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export type ResolvedDownload = {
  link_id: string;
  release_id: string;
  storage_prefix: string | null;
  manifest: { files?: { path: string; bytes: number; sha256: string }[] } | null;
  version: string;
  program_code: string;
  recipient: string;
  expires_at: string;
};

/**
 * Resolve a buyer link's secret token (spec: Delivery). Only the token's SHA-256 is stored; the
 * database returns the release only while the link is unexpired, unrevoked and the release is
 * still deliverable. Buyers never sign in, so this runs with the service role on the server.
 */
export async function resolveDownload(token: string): Promise<ResolvedDownload | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const sha = createHash('sha256').update(token).digest('hex');
  const { data, error } = await (
    createAdminClient().rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: ResolvedDownload[] | null; error: unknown }>
  )('resolve_release_download', { p_token_sha256: sha });
  if (error || !data?.[0]?.storage_prefix) return null;
  return data[0];
}
