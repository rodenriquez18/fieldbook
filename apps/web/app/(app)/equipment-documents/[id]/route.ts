import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Open an equipment manual or IQ/OQ/PQ record. The row must be readable by the signed-in user
 * (RLS: Tenkara staff, or the machine's company) and the file must have arrived; then a
 * 60-second signed URL.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: d } = await supabase
    .from('equipment_documents')
    .select('storage_path, file_name, received_at')
    .eq('id', id)
    .maybeSingle();
  if (!d?.received_at) return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('equipment-documents')
    .createSignedUrl(d.storage_path, 60, { download: d.file_name });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
