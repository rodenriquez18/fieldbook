import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Open a guideline file (PDF attachment or example photo). The row must be readable by the
 * signed-in user (RLS: whoever may read the version's guidelines, or a designer); then a
 * 60-second signed URL. PDFs download; photos open inline so they can be shown in the page.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: f } = await supabase
    .from('guideline_files')
    .select('storage_path, file_name, mime_type, received_at')
    .eq('id', id)
    .maybeSingle();
  if (!f?.received_at) return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('guideline-files')
    .createSignedUrl(
      f.storage_path,
      60,
      f.mime_type === 'application/pdf' ? { download: f.file_name } : undefined,
    );
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
