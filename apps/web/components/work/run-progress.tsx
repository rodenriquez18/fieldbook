import { getTranslations } from 'next-intl/server';
import { summariseObservations, type ChecklistStatus, type ScheduledSlot } from '@fieldbook/domain';
import { Badge } from '@/components/ui/badge';
import type { Tone } from '@/lib/status';

/**
 * A run's progress checklist (spec: Guidelines and progress checklist): production, labels, every
 * scheduled check-in by status, data review and expert verification. Factories see it on the run;
 * Datafield sees the same items across every manufacturer.
 */
export interface RunProgressInput {
  readonly stage: string;
  readonly qualityStatus: string;
  readonly expertStatus: string;
  readonly samples: readonly { status: string }[];
  readonly observations: readonly (ScheduledSlot & { kind: string })[];
}

export const CHECK_TONE: Record<ChecklistStatus, Tone> = {
  done: 'ok',
  due: 'info',
  upcoming: 'neutral',
  overdue: 'warn',
  needs_correction: 'warn',
  missed: 'bad',
  not_applicable: 'neutral',
};

export function runProgress(input: RunProgressInput, now: Date) {
  return summariseObservations(
    input.observations.filter((o) => o.kind === 'scheduled'),
    now,
  );
}

export function ProgressBar({ share, label }: { share: number; label: string }) {
  const pct = Math.round(share * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
    >
      <div className="h-full bg-ok" style={{ width: `${pct}%` }} />
    </div>
  );
}

export async function RunProgress({ input, now }: { input: RunProgressInput; now: Date }) {
  const t = await getTranslations('Work.progress');
  const p = runProgress(input, now);
  const labelled = input.samples.filter((s) => s.status !== 'awaiting_label').length;
  const items: { key: string; label: string; status: ChecklistStatus }[] = [
    {
      key: 'production',
      label: t('production'),
      status: input.stage === 'produced' ? 'done' : 'upcoming',
    },
    {
      key: 'labels',
      label: t('labels', { done: labelled, total: input.samples.length }),
      status:
        input.samples.length === 0
          ? 'upcoming'
          : labelled === input.samples.length
            ? 'done'
            : 'due',
    },
    {
      key: 'review',
      label: t('review'),
      status:
        input.qualityStatus === 'verified' || input.qualityStatus === 'incomplete'
          ? 'done'
          : input.qualityStatus === 'needs_correction'
            ? 'needs_correction'
            : 'upcoming',
    },
  ];
  if (input.expertStatus !== 'not_required')
    items.push({
      key: 'expert',
      label: t('expert'),
      status: input.expertStatus === 'verified' ? 'done' : 'upcoming',
    });
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <span className="text-body">{i.label}</span>
            <Badge tone={CHECK_TONE[i.status]}>{t(`status.${i.status}`)}</Badge>
          </li>
        ))}
        <li className="flex flex-col gap-2 px-4 py-3">
          <span className="flex flex-wrap items-center justify-between gap-2 text-body">
            <span>
              {t('checkins', { done: p.counts.done, total: p.total - p.counts.not_applicable })}
            </span>
            <span className="flex flex-wrap gap-1">
              {(Object.keys(p.counts) as ChecklistStatus[])
                .filter((k) => k !== 'done' && p.counts[k] > 0)
                .map((k) => (
                  <Badge key={k} tone={CHECK_TONE[k]}>
                    {t(`status.${k}`)}: {p.counts[k]}
                  </Badge>
                ))}
            </span>
          </span>
          <ProgressBar share={p.share} label={t('checkinsBar')} />
        </li>
      </ul>
    </div>
  );
}
