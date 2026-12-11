import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { signedAgreementPdf } from '@/lib/agreements/pdf';
import { createClient } from '@/lib/supabase/server';

/** The signed agreement PDF. Read as the signed-in user: RLS decides who may download it. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: a } = await supabase
    .from('agreements')
    .select(
      'version, terms_text, terms_sha256, programs ( code, program_type ), agreement_acceptances ( full_name, job_title, accepted_at, ip_address, user_agent, version )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!a || !a.terms_sha256) return new NextResponse('Not found', { status: 404 });
  const acc = a.agreement_acceptances;
  const pdf = await signedAgreementPdf({
    title: `Agreement for program ${a.programs?.code ?? ''}, version ${a.version}`,
    termsText: a.terms_text,
    termsSha256: a.terms_sha256,
    synthetic: a.programs?.program_type !== 'real',
    acceptance: acc
      ? {
          fullName: acc.full_name ?? '',
          jobTitle: acc.job_title ?? '',
          acceptedAt: new Date(acc.accepted_at).toISOString(),
          ipAddress: acc.ip_address ?? '',
          userAgent: acc.user_agent ?? '',
          version: acc.version ?? a.version,
        }
      : null,
  });
  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="agreement-${a.programs?.code ?? ''}-v${a.version}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
