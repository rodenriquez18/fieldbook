import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextInput } from '@/components/design/inputs';
import { Badge } from '@/components/ui/badge';
import { Measure } from '@/components/ui/measure';
import { type Tone } from '@/lib/status';
import { saveInstrumentMapping, setInstrumentClockOffset } from '@/lib/work/instrument-actions';

export interface InstrumentFileRow {
  id: string;
  file_name: string;
  status: 'pending_upload' | 'received' | 'needs_mapping' | 'parsed' | 'failed';
  status_detail: string;
  equipment_id: string;
  created_at: string;
  clock_offset_s: number;
  equipment: { name: string } | null;
}

export interface SeriesRow {
  id: string;
  instrument_file_id: string | null;
  reading_count: number;
  min_value: number;
  max_value: number;
  mean_value: number;
  target_value: number | null;
  tolerance: number | null;
  seconds_outside_tolerance: number | null;
  peak_deviation: number | null;
  equipment_calibrated: boolean | null;
  started_at: string;
  ended_at: string;
  variables: { name: string; unit: string | null } | null;
}

const STATUS_TONE: Record<InstrumentFileRow['status'], Tone> = {
  pending_upload: 'neutral',
  received: 'info',
  needs_mapping: 'warn',
  parsed: 'ok',
  failed: 'bad',
};

/** The columns the worker found in a file waiting for a mapping ("Columns found: a, b"). */
export function detectedColumns(detail: string): string[] {
  const m = /^Columns found: (.*)$/.exec(detail);
  return m?.[1] ? m[1].split(', ').filter(Boolean) : [];
}

/** "5.0 min", "40 s", "1.5 h": time spent outside the tolerance band. */
export function formatDuration(seconds: number): string {
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)} h`;
  if (seconds >= 60) return `${(seconds / 60).toFixed(1)} min`;
  return `${Math.round(seconds)} s`;
}

/**
 * Instrument files attached to a run and the series parsed from them: min, max, mean and time
 * outside the target's tolerance, with excursions highlighted (QA-028). A Datafield designer maps
 * the columns of a file from an instrument seen for the first time; the mapping is kept.
 */
export async function InstrumentFiles({
  runId,
  programId,
  files,
  series,
  canMap,
  numericVariables,
  canSetClock = false,
}: {
  runId: string;
  programId: string;
  files: readonly InstrumentFileRow[];
  series: readonly SeriesRow[];
  canMap: boolean;
  numericVariables: readonly { key: string; name: string }[];
  /** The company may note the logger's clock offset until the run is verified (ADR 0009). */
  canSetClock?: boolean;
}) {
  const t = await getTranslations('Work.instruments');
  const format = await getFormatter();
  if (files.length === 0) return <p className="text-body text-ink-muted">{t('none')}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {files.map((f) => {
        const fileSeries = series.filter((s) => s.instrument_file_id === f.id);
        const columns = f.status === 'needs_mapping' ? detectedColumns(f.status_detail) : [];
        return (
          <li
            key={f.id}
            className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="flex flex-col">
                <span className="font-mono text-body">{f.file_name}</span>
                <span className="text-dense text-ink-muted">
                  {f.equipment?.name} ·{' '}
                  {format.dateTime(new Date(f.created_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </span>
              <Badge tone={STATUS_TONE[f.status]}>{t(`status.${f.status}`)}</Badge>
            </div>
            {f.status === 'parsed' && (
              <p className="text-dense text-ink-muted" data-testid={`clock-${f.id}`}>
                {Number(f.clock_offset_s) === 0
                  ? t('clockInStep')
                  : t('clockOffset', { seconds: Number(f.clock_offset_s) })}
              </p>
            )}
            {f.status === 'parsed' && canSetClock && (
              <details className="text-dense">
                <summary className="cursor-pointer text-accent">
                  {t('clockSet', { name: f.file_name })}
                </summary>
                <ActionForm action={setInstrumentClockOffset} submitLabel={t('clockSave')}>
                  <Hidden values={{ fileId: f.id, runId }} />
                  <TextInput
                    label={t('clockSeconds', { name: f.file_name })}
                    name="seconds"
                    inputMode="decimal"
                    defaultValue={String(f.clock_offset_s)}
                    help={t('clockHelp')}
                  />
                </ActionForm>
              </details>
            )}
            {(f.status === 'failed' || f.status === 'needs_mapping') && f.status_detail && (
              <p className="text-dense text-ink-muted">{f.status_detail}</p>
            )}
            {f.status === 'needs_mapping' && !canMap && (
              <p className="text-dense text-ink-muted">{t('waitingForMapping')}</p>
            )}
            {f.status === 'needs_mapping' && canMap && columns.length > 0 && (
              <section
                aria-label={t('mapTitle', { name: f.file_name })}
                className="flex flex-col gap-3"
              >
                <h3 className="text-dense font-medium">{t('mapTitle', { name: f.file_name })}</h3>
                <p className="text-dense text-ink-muted">{t('mapHelp')}</p>
                <ActionForm action={saveInstrumentMapping} submitLabel={t('saveMapping')}>
                  <Hidden values={{ programId, equipmentId: f.equipment_id, runId }} />
                  <div className="grid gap-3 md:grid-cols-2">
                    <Select
                      label={t('timeColumn')}
                      name="timeColumn"
                      defaultValue={columns[0]}
                      options={columns.map((c) => ({ value: c, label: c }))}
                    />
                    {columns.slice(1).map((c) => (
                      <div key={c}>
                        <input type="hidden" name="column" value={c} />
                        <Select
                          label={t('columnTo', { column: c })}
                          name="variable"
                          defaultValue=""
                          options={[
                            { value: '', label: t('notUsed') },
                            ...numericVariables.map((v) => ({ value: v.key, label: v.name })),
                          ]}
                        />
                      </div>
                    ))}
                  </div>
                </ActionForm>
              </section>
            )}
            {fileSeries.length > 0 && (
              <ul className="flex flex-col gap-3 md:hidden">
                {fileSeries.map((s) => {
                  const unit = s.variables?.unit ?? '';
                  const out = s.seconds_outside_tolerance;
                  return (
                    <li
                      key={s.id}
                      className="flex flex-col gap-1 border-t border-rule pt-3 text-dense"
                    >
                      <span className="flex flex-wrap items-center gap-2 text-body font-medium">
                        {s.variables?.name}
                        {out !== null && Number(out) > 0 && (
                          <Badge tone="bad">{t('excursion')}</Badge>
                        )}
                        {s.equipment_calibrated === false && (
                          <Badge tone="warn">{t('notCalibrated')}</Badge>
                        )}
                      </span>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
                        <dt className="text-ink-muted">{t('readings')}</dt>
                        <dd>{s.reading_count}</dd>
                        <dt className="text-ink-muted">{t('range')}</dt>
                        <dd>
                          <Measure value={`${s.min_value}–${s.max_value}`} unit={unit} />
                        </dd>
                        <dt className="text-ink-muted">{t('mean')}</dt>
                        <dd>
                          <Measure value={String(s.mean_value)} unit={unit} />
                        </dd>
                        {s.target_value !== null && (
                          <>
                            <dt className="text-ink-muted">{t('target')}</dt>
                            <dd>
                              <Measure
                                value={`${s.target_value}${s.tolerance !== null ? ` ± ${s.tolerance}` : ''}`}
                                unit={unit}
                              />
                            </dd>
                          </>
                        )}
                        {out !== null && (
                          <>
                            <dt className="text-ink-muted">{t('outside')}</dt>
                            <dd>{formatDuration(Number(out))}</dd>
                          </>
                        )}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
            {fileSeries.length > 0 && (
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-dense tabular-nums">
                  <thead className="text-ink-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">{t('variable')}</th>
                      <th className="py-1 pr-3 font-medium">{t('readings')}</th>
                      <th className="py-1 pr-3 font-medium">{t('range')}</th>
                      <th className="py-1 pr-3 font-medium">{t('mean')}</th>
                      <th className="py-1 pr-3 font-medium">{t('target')}</th>
                      <th className="py-1 font-medium">{t('outside')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {fileSeries.map((s) => {
                      const unit = s.variables?.unit ?? '';
                      const out = s.seconds_outside_tolerance;
                      return (
                        <tr key={s.id}>
                          <td className="py-2 pr-3">{s.variables?.name}</td>
                          <td className="py-2 pr-3">{s.reading_count}</td>
                          <td className="py-2 pr-3">
                            <Measure value={`${s.min_value}–${s.max_value}`} unit={unit} />
                          </td>
                          <td className="py-2 pr-3">
                            <Measure value={String(s.mean_value)} unit={unit} />
                          </td>
                          <td className="py-2 pr-3">
                            {s.target_value !== null ? (
                              <Measure
                                value={`${s.target_value}${s.tolerance !== null ? ` ± ${s.tolerance}` : ''}`}
                                unit={unit}
                              />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2">
                            <span className="flex flex-wrap items-center gap-2">
                              {out === null ? '—' : formatDuration(Number(out))}
                              {out !== null && Number(out) > 0 && (
                                <Badge tone="bad">{t('excursion')}</Badge>
                              )}
                              {s.equipment_calibrated === false && (
                                <Badge tone="warn">{t('notCalibrated')}</Badge>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
