import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Download one release file: the release must be readable by the signed-in user (RLS: Datafield
 * staff), and the path must be in its manifest. Then a 60-second signed URL (spec: logged,
 * time-limited links; buyers never log in).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; path: string[] }> },
) {
  const { id, path } = await params;
  const user = await requireActiveUser();
  const supabase = await createClient();
  const { data: release } = await supabase
    .from('dataset_releases')
    .select('id, manifest, storage_prefix')
    .eq('id', id)
    .maybeSingle();
  const file = path.map(decodeURIComponent).join('/');
  const listed = ((release?.manifest as { files?: { path: string }[] } | null)?.files ?? []).some(
    (f) => f.path === file,
  );
  if (!release?.storage_prefix || (!listed && file !== 'manifest.json'))
    return new NextResponse('Not found', { status: 404 });
  const admin = createAdminClient();
  await admin.rpc('write_audit_event', {
    p_actor_id: user.id,
    p_action: 'release_files.downloaded',
    p_entity_type: 'dataset_releases',
    p_entity_id: release.id,
    p_details: { file },
  });
  const signed = await admin.storage
    .from('releases')
    .createSignedUrl(`${release.storage_prefix}/${file}`, 60, {
      download: file.split('/').at(-1) ?? 'file',
    });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
