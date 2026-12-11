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
  for (const e of rows) {
    const thumb = e.evidence_derivatives.find((d) => d.kind === 'thumbnail');
    const display = e.evidence_derivatives.find((d) => d.kind === 'display');
    const [t, f] = await Promise.all([
      thumb
        ? storage.from('evidence-derivatives').createSignedUrl(thumb.storage_path, 600)
        : storage.from('evidence-originals').createSignedUrl(e.storage_path, 600),
      display
        ? storage.from('evidence-derivatives').createSignedUrl(display.storage_path, 600)
        : storage.from('evidence-originals').createSignedUrl(e.storage_path, 600),
    ]);
    if (t.data && f.data) out.set(e.id, { thumb: t.data.signedUrl, full: f.data.signedUrl });
  }
  return out;
}
