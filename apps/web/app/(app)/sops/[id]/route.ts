import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** Open an SOP's PDF: the row must be readable (RLS) and its file arrived; then a 60-second link. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: s } = await supabase
    .from('sops')
    .select('storage_path, file_name, received_at')
    .eq('id', id)
    .maybeSingle();
  if (!s?.received_at) return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('sops')
    .createSignedUrl(s.storage_path, 60, { download: s.file_name });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
