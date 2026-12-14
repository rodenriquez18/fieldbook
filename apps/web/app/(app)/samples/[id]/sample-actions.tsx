'use client';

import { useTranslations } from 'next-intl';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextInput } from '@/components/design/inputs';
import { endSample, recordCustody, splitSample } from '@/lib/work/custody-actions';

/**
 * What can happen to a sample after it's labelled (spec: chain of custody): moved, shipped or
 * received; split into child samples with their own IDs (QA-009); or ended (QA-048).
 * Each is behind a disclosure so the observation form stays the main thing on the page.
 */
export function SampleActions({ sampleId }: { sampleId: string }) {
  const t = useTranslations('Work.sample.actions');
  return (
    <section aria-labelledby="sample-actions" className="flex flex-col gap-3">
      <h2 id="sample-actions" className="text-title font-semibold">
        {t('title')}
      </h2>
      <details className="rounded-md border border-rule bg-surface p-4">
        <summary className="min-h-11 cursor-pointer text-body font-medium">{t('move')}</summary>
        <ActionForm action={recordCustody} submitLabel={t('record')} reset className="pt-3">
          <Hidden values={{ sampleId }} />
          <Select
            label={t('what')}
            name="kind"
            options={[
              { value: 'moved', label: t('kind.moved') },
              { value: 'shipped', label: t('kind.shipped') },
              { value: 'received', label: t('kind.received') },
            ]}
          />
          <TextInput label={t('location')} name="location" help={t('locationHelp')} />
          <TextInput label={t('note')} name="note" />
        </ActionForm>
      </details>
      <details className="rounded-md border border-rule bg-surface p-4">
        <summary className="min-h-11 cursor-pointer text-body font-medium">{t('split')}</summary>
        <p className="pt-3 text-dense text-ink-muted">{t('splitHelp')}</p>
        <ActionForm action={splitSample} submitLabel={t('splitButton')} reset className="pt-3">
          <Hidden values={{ sampleId }} />
          <TextInput
            label={t('count')}
            name="count"
            inputMode="numeric"
            defaultValue="2"
            required
          />
          <TextInput label={t('why')} name="note" required />
        </ActionForm>
      </details>
      <details className="rounded-md border border-rule bg-surface p-4">
        <summary className="min-h-11 cursor-pointer text-body font-medium">{t('end')}</summary>
        <p className="pt-3 text-dense text-ink-muted">{t('endHelp')}</p>
        <ActionForm
          action={endSample}
          submitLabel={t('endButton')}
          variant="destructive"
          className="pt-3"
        >
          <Hidden values={{ sampleId }} />
          <Select
            label={t('status')}
            name="status"
            options={[
              { value: 'destroyed', label: t('statusOption.destroyed') },
              { value: 'consumed', label: t('statusOption.consumed') },
              { value: 'lost', label: t('statusOption.lost') },
              { value: 'transferred', label: t('statusOption.transferred') },
            ]}
          />
          <TextInput label={t('reason')} name="reason" required />
        </ActionForm>
      </details>
    </section>
  );
}
