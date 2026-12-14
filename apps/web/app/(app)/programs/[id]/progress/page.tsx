import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { summariseObservations } from '@fieldbook/domain';
import { PageHeader } from '@/components/shell/page-header';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { ProgressBar, RunProgress } from '@/components/work/run-progress';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/**
 * The program's progress checklist for Datafield (spec: Guidelines and progress checklist): every
 * allocated run, its samples and check-ins, across every manufacturer, read as the signed-in user.
 */
export default async function ProgramProgressPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireActiveUser();
  const t = await getTranslations('Work.progress');
  const s = await getTranslations('Status');
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select('id, code, program_type')
    .eq('id', id)
    .maybeSingle();
  if (!program) notFound();
  const { data: runs } = await supabase
    .from('runs')
    .select(
      'id, code, stage, quality_status, expert_status, assignment_id, assignments ( organizations ( code ) ), design_conditions ( code ), samples ( status ), observations ( kind, status, window_start, window_end, late_until )',
    )
    .eq('program_id', id)
    .not('assignment_id', 'is', null)
    .order('run_number');
  const now = new Date();
  const all = (runs ?? []).flatMap((r) =>
    r.observations
      .filter((o) => o.kind === 'scheduled')
      .map((o) => ({
        status: o.status,
        windowStart: o.window_start,
        windowEnd: o.window_end,
        lateUntil: o.late_until,
      })),
  );
  const overall = summariseObservations(all, now);

  return (
    <>
      <PageHeader
        title={t('programTitle', { program: program.code })}
        actions={
          program.program_type !== 'real' ? <SyntheticMarker label={s('synthetic')} /> : undefined
        }
      />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <Link href={`/programs/${id}`} className="text-dense text-accent underline">
          {program.code}
        </Link>
        <p className="text-body text-ink-muted">{t('programIntro')}</p>
        {(runs ?? []).length === 0 ? (
          <p className="text-body text-ink-muted">{t('none')}</p>
        ) : (
          <>
            <section aria-labelledby="overall" className="flex flex-col gap-2">
              <h2 id="overall" className="text-title font-semibold">
                {t('overall')}
              </h2>
              <p className="text-body">
                {t('checkins', {
                  done: overall.counts.done,
                  total: overall.total - overall.counts.not_applicable,
                })}
              </p>
              <ProgressBar share={overall.share} label={t('overall')} />
            </section>
            {(runs ?? []).map((r) => (
              <section key={r.id} aria-labelledby={`run-${r.id}`} className="flex flex-col gap-3">
                <h2 id={`run-${r.id}`} className="text-title font-semibold">
                  <Link href={`/review/${r.id}`} className="text-accent underline">
                    {r.code}
                  </Link>{' '}
                  <span className="text-body font-normal text-ink-muted">
                    · {r.assignments?.organizations?.code} · {r.design_conditions?.code}
                  </span>
                </h2>
                <RunProgress
                  now={now}
                  input={{
                    stage: r.stage,
                    qualityStatus: r.quality_status,
                    expertStatus: r.expert_status,
                    samples: r.samples,
                    observations: r.observations.map((o) => ({
                      kind: o.kind,
                      status: o.status,
                      windowStart: o.window_start,
                      windowEnd: o.window_end,
                      lateUntil: o.late_until,
                    })),
                  }}
                />
              </section>
            ))}
          </>
        )}
      </div>
    </>
  );
}
