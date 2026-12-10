import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DATA_QUALITY_STATUSES, EXPERIMENT_OUTCOMES } from '@fieldbook/domain';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Measure } from '@/components/ui/measure';
import { Skeleton } from '@/components/ui/skeleton';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { OUTCOME_TONE, QUALITY_TONE, SUBMISSION_TONE, type SubmissionState } from '@/lib/status';

export const metadata: Metadata = { robots: { index: false } };

/**
 * Internal reference page for design review and the 375/768/1280 screenshots in UI PRs.
 * Shows only tokens, components and labels; no data.
 */
export default async function DesignSystemPage() {
  const t = await getTranslations('DesignSystem');
  const s = await getTranslations('Status');
  const submissions = Object.keys(SUBMISSION_TONE) as SubmissionState[];

  return (
    <main className="mx-auto flex max-w-[1280px] flex-col gap-8 px-4 py-6 md:px-8">
      <header className="flex flex-col gap-2 border-b border-rule pb-4">
        <div className="flex items-center gap-3">
          <h1 className="text-page font-semibold">{t('title')}</h1>
          <SyntheticMarker label={s('synthetic')} />
        </div>
        <p className="text-dense text-ink-muted">{t('intro')}</p>
      </header>

      <section aria-labelledby="buttons" className="flex flex-col gap-3">
        <h2 id="buttons" className="text-title font-semibold">
          {t('buttons')}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>{t('primary')}</Button>
          <Button variant="secondary">{t('secondary')}</Button>
          <Button variant="tertiary">{t('tertiary')}</Button>
          <Button size="dense" variant="secondary">
            {t('secondary')}
          </Button>
        </div>
      </section>

      <section aria-labelledby="fields" className="flex max-w-[720px] flex-col gap-4">
        <h2 id="fields" className="text-title font-semibold">
          {t('fields')}
        </h2>
        <Field
          label={t('mixingSpeed')}
          help={t('mixingHelp')}
          unit="RPM"
          inputMode="decimal"
          target={`${t('targetLabel')}: 800 RPM`}
          defaultValue="812"
        />
        <Field
          label={t('temperature')}
          unit="°C"
          inputMode="decimal"
          error={t('temperatureError')}
          defaultValue="sixty"
        />
      </section>

      <section aria-labelledby="statuses" className="flex flex-col gap-4">
        <h2 id="statuses" className="text-title font-semibold">
          {t('statuses')}
        </h2>
        <div className="flex flex-col gap-2">
          <h3 className="text-dense font-medium text-ink-muted">{t('qualityHeading')}</h3>
          <div className="flex flex-wrap gap-2">
            {DATA_QUALITY_STATUSES.map((q) => (
              <Badge key={q} tone={QUALITY_TONE[q]}>
                {s(`quality.${q}`)}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-dense font-medium text-ink-muted">{t('outcomeHeading')}</h3>
          <div className="flex flex-wrap gap-2">
            {EXPERIMENT_OUTCOMES.map((o) => (
              <Badge key={o} tone={OUTCOME_TONE[o]}>
                {s(`outcome.${o}`)}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-dense font-medium text-ink-muted">{t('submissionHeading')}</h3>
          <div className="flex flex-wrap gap-2">
            {submissions.map((st) => (
              <Badge key={st} tone={SUBMISSION_TONE[st]}>
                {s(`submission.${st}`, { percent: 42, time: '14:32' })}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="type" className="flex flex-col gap-2">
        <h2 id="type" className="text-title font-semibold">
          {t('typeHeading')}
        </h2>
        <p className="text-body">
          {t('sampleId')}: <span className="font-mono whitespace-nowrap">FB-000-R001-S01</span> ·{' '}
          <Measure value="2,450" unit="cP" /> · <Measure value="60" unit="°C" />
        </p>
        <div role="status" aria-label={t('loading')} className="flex max-w-[480px] flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </section>
    </main>
  );
}
