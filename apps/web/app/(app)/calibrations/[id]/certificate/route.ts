import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Open a calibration certificate file. The calibration must be readable by the signed-in user
 * (RLS: Datafield staff, or the company that owns the instrument) and its file must have arrived;
 * then a 60-second signed URL.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: c } = await supabase
    .from('calibrations')
    .select('certificate_path, certificate_file_name, certificate_received_at')
    .eq('id', id)
    .maybeSingle();
  if (!c?.certificate_path || !c.certificate_received_at)
    return new NextResponse('Not found', { status: 404 });
  const signed = await createAdminClient()
    .storage.from('calibration-certificates')
    .createSignedUrl(c.certificate_path, 60, {
      download: c.certificate_file_name ?? 'certificate',
    });
  if (signed.error) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.data.signedUrl, 303);
}
