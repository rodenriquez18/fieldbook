import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Short-lived signed URLs for evidence the signed-in user has ALREADY been allowed to read (the
 * caller selected these rows through RLS). Lists use the thumbnail; the display copy opens on tap;
 * the original is used only until the worker has made the derivatives.
 */
export interface VisibleEvidence {
  readonly id: string;
  readonly storage_path: string;
  readonly evidence_derivatives: readonly { kind: string; storage_path: string }[];
}

export async function evidenceUrls(
  rows: readonly VisibleEvidence[],
): Promise<Map<string, { thumb: string; full: string }>> {
  const out = new Map<string, { thumb: string; full: string }>();
  if (rows.length === 0) return out;
  const storage = createAdminClient().storage;
  // Which stored file each picture uses: the derivative where the worker has made it, else the
  // original. Signed in one request per bucket, not two requests per photo.
  const picks = rows.map((e) => {
    const thumb = e.evidence_derivatives.find((d) => d.kind === 'thumbnail');
    const display = e.evidence_derivatives.find((d) => d.kind === 'display');
    return {
      id: e.id,
      thumb: thumb
        ? { bucket: 'evidence-derivatives', path: thumb.storage_path }
        : { bucket: 'evidence-originals', path: e.storage_path },
      full: display
        ? { bucket: 'evidence-derivatives', path: display.storage_path }
        : { bucket: 'evidence-originals', path: e.storage_path },
    };
  });
  const signed = new Map<string, string>();
  for (const bucket of ['evidence-derivatives', 'evidence-originals']) {
    const paths = [
      ...new Set(
        picks.flatMap((p) =>
          [p.thumb, p.full].filter((f) => f.bucket === bucket).map((f) => f.path),
        ),
      ),
    ];
    if (paths.length === 0) continue;
    const { data } = await storage.from(bucket).createSignedUrls(paths, 600);
    for (const d of data ?? [])
      if (d.path && d.signedUrl && !d.error) signed.set(`${bucket}/${d.path}`, d.signedUrl);
  }
  for (const p of picks) {
    const thumb = signed.get(`${p.thumb.bucket}/${p.thumb.path}`);
    const full = signed.get(`${p.full.bucket}/${p.full.path}`);
    if (thumb && full) out.set(p.id, { thumb, full });
  }
  return out;
}
