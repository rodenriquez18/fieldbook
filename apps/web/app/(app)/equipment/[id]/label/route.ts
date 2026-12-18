import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { labelPng } from '@/lib/work/labels';
import { createClient } from '@/lib/supabase/server';

/**
 * A machine's QR label as a PNG, to stick on it (ADR 0009): scanning it puts the machine on a run.
 * Read as the signed-in user, so only those who may see the machine get its label.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: e } = await supabase
    .from('equipment')
    .select('label_code')
    .eq('id', id)
    .maybeSingle();
  if (!e) return new NextResponse('Not found', { status: 404 });
  const png = await labelPng(e.label_code);
  return new NextResponse(png as unknown as BodyInit, {
    headers: {
      'content-type': 'image/png',
      'content-disposition': `attachment; filename="${e.label_code}.png"`,
      'cache-control': 'private, no-store',
    },
  });
}
