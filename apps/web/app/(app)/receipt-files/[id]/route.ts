import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** Open a receipt's certificate, packing slip or photo: readable row (RLS), arrived file, 60 s link. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: f } = await supabase
    .from('material_receipt_files')
    .select('storage_path, file_name, received_at')
    .eq('id', id)
    .maybeSingle();
  if (!f?.received_at) return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('receipt-files')
    .createSignedUrl(f.storage_path, 60, { download: f.file_name });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
