import { NextResponse, type NextRequest } from 'next/server';
import { requireActiveUser } from '@/lib/auth/session';
import { labelsPdf } from '@/lib/work/labels';
import { createClient } from '@/lib/supabase/server';

/** The run's sample labels as a PDF. Read as the signed-in user: RLS decides who may print. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const supabase = await createClient();
  const { data: run } = await supabase
    .from('runs')
    .select(
      'code, programs ( code, program_type ), samples ( id, code, storage_condition, sample_number ), observations ( sample_id, window_end, status, kind )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!run || run.samples.length === 0) return new NextResponse('Not found', { status: 404 });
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
      'content-disposition': `inline; filename="labels-${run.programs?.code ?? ''}-${run.code ?? ''}.pdf"`,
      'cache-control': 'private, no-store',
    },
  });
}
