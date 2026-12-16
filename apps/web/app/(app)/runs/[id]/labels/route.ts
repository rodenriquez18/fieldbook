import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { labelPng, labelsPdf } from '@/lib/work/labels';
import { createClient } from '@/lib/supabase/server';

/**
 * The run's sample labels: the PDF sheet, or one sample's QR code as a PNG (`?label=<sample ID>`).
 * `?download=1` saves the PDF instead of opening it. Read as the signed-in user: RLS decides who may
 * print. A download is a print: the same first-print and supervisor-reprint rules apply.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'code, programs ( code, program_type ), samples ( id, code, storage_condition, sample_number ), observations ( sample_id, window_end, status, kind )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run || run.samples.length === 0) return new NextResponse('Not found', { status: 404 });
  const wanted = request.nextUrl.searchParams.get('label');
  const single = wanted && wanted !== 'pdf' ? run.samples.find((x) => x.code === wanted) : null;
  if (wanted && wanted !== 'pdf' && !single) return new NextResponse('Not found', { status: 404 });
  // The first print is part of logging the run; a reprint needs a supervisor and is logged on every
  // sample (spec: Fallbacks). Staff only view labels, so nothing is recorded for them.
  const recorder = user.memberships.some((m) => m.organizationKind === 'manufacturer');
  if (recorder) {
    const reason = request.nextUrl.searchParams.get('reason')?.slice(0, 200) ?? null;
    const { error } = await supabase.rpc('record_label_print', {
      p_run: id,
      ...(reason ? { p_reason: reason } : {}),
    });
    if (error) return new NextResponse(error.message, { status: 403 });
  }
  if (single) {
    const png = await labelPng(single.code);
    return new NextResponse(png as unknown as BodyInit, {
      headers: {
        'content-type': 'image/png',
        'content-disposition': `attachment; filename="${single.code}.png"`,
        'cache-control': 'private, no-store',
      },
    });
  }
  const next = (sampleId: string) => {
    const due = run.observations
      .filter(
        (o) =>
          o.sample_id === sampleId &&
          o.kind === 'scheduled' &&
          o.status === 'scheduled' &&
          o.window_end,
      )
      .map((o) => o.window_end as string)
      .sort()[0];
    return due ? new Date(due).toISOString().slice(0, 10) : null;
  };
  const pdf = await labelsPdf(
    [...run.samples]
      .sort((a, b) => a.sample_number - b.sample_number)
      .map((s) => ({
        code: s.code,
        program: run.programs?.code ?? '',
        run: run.code ?? '',
        storage: s.storage_condition,
        nextObservation: next(s.id),
        synthetic: run.programs?.program_type !== 'real',
      })),
  );
  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `${request.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="labels-${run.programs?.code ?? ''}-${run.code ?? ''}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
