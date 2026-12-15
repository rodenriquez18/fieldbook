import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Open a task's proof file. The task must be readable by the signed-in user (RLS: Datafield staff,
 * or the manufacturer it belongs to) and its proof must have arrived; then a 60-second signed URL.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: item } = await supabase
    .from('checklist_items')
    .select('proof_path, proof_file_name, proof_received_at')
    .eq('id', id)
    .maybeSingle();
  if (!item?.proof_path || !item.proof_received_at)
    return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('checklist-proofs')
    .createSignedUrl(item.proof_path, 60, { download: item.proof_file_name ?? 'proof' });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
