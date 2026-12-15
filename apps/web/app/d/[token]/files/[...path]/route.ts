import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveDownload } from '@/lib/releases/download';

/**
 * One file through a buyer link (spec: Delivery): the token must resolve, the path must be in the
 * release's manifest (or be the manifest), the download is logged against the link, then a
 * 60-second signed URL.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string; path: string[] }> },
) {
  const { token, path } = await params;
  const d = await resolveDownload(token);
  const file = path.map(decodeURIComponent).join('/');
  const listed = (d?.manifest?.files ?? []).some((f) => f.path === file);
  if (!d || (!listed && file !== 'manifest.json'))
    return new NextResponse('Not found', { status: 404 });
  const admin = createAdminClient();
  const logged = await (
    admin.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ error: unknown }>
  )('record_release_download', { p_link: d.link_id, p_file: file });
  if (logged.error) return new NextResponse('Try again', { status: 503 });
  const signed = await admin.storage
    .from('releases')
    .createSignedUrl(`${d.storage_prefix}/${file}`, 60, {
      download: file.split('/').at(-1) ?? 'file',
    });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
