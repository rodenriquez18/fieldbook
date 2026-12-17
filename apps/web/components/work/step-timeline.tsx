import { getFormatter, getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { elapsedSeconds, formatDuration, stepLabel } from '@/lib/work/steps';

/**
 * The run's steps as recorded (ADR 0009), for reviewers: start and finish on the server's clock
 * (the device's own clock corrected by the gap it reported), how long each took against the plan,
 * and the device's clock gap, so a reader can trust the times or see why not.
 */
export async function StepTimeline({ runId, versionId }: { runId: string; versionId: string }) {
  const t = await getTranslations('Work.stepTimeline');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: steps }, { data: records }, { data: sensors }] = await Promise.all([
    supabase
      .from('process_steps')
      .select('id, step_number, title, timed, planned_seconds, variable_keys')
      .eq('protocol_version_id', versionId)
      .order('step_number'),
    supabase
      .from('run_step_records')
      .select(
        'step_id, started_at, ended_at, device_offset_ms, note, run_step_evidence ( evidence ( kind ) )',
      )
      .eq('run_id', runId),
    // Logger readings during each step and at its end (ADR 0009).
    supabase.rpc('step_sensor_summary', { p_run: runId }),
  ]);
  const recorded = (steps ?? [])
    .map((s) => ({ s, r: (records ?? []).find((x) => x.step_id === s.id) }))
    .filter((x) => x.r);
  if (recorded.length === 0) return null;
  const onServer = (iso: string | null, offset: number) =>
    iso
      ? format.dateTime(new Date(Date.parse(iso) - offset), {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : '';
  return (
    <section aria-labelledby="step-timeline" className="flex flex-col gap-3">
      <h2 id="step-timeline" className="text-title font-semibold">
        {t('title')}
      </h2>
      <div className="overflow-x-auto rounded-md border border-rule bg-surface">
        <table className="w-full text-dense">
          <thead className="bg-surface-sunken text-left">
            <tr>
              <th className="px-3 py-2">{t('step')}</th>
              <th className="px-3 py-2">{t('start')}</th>
              <th className="px-3 py-2">{t('finish')}</th>
              <th className="px-3 py-2">{t('took')}</th>
              <th className="px-3 py-2">{t('clock')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {recorded.map(({ s, r }) => {
              if (!r) return null;
              const took = elapsedSeconds(r.started_at, r.ended_at);
              const offsetS = Math.round(r.device_offset_ms / 1000);
              return (
                <tr key={s.id}>
                  <td className="px-3 py-2">
                    {stepLabel(s)}
                    {r.note && <span className="block text-ink-muted">{r.note}</span>}
                    {(r.run_step_evidence ?? []).length > 0 && (
                      <span className="block text-ink-muted">
                        {t('media', {
                          photos: (r.run_step_evidence ?? []).filter(
                            (x) => x.evidence?.kind === 'photo',
                          ).length,
                          videos: (r.run_step_evidence ?? []).filter(
                            (x) => x.evidence?.kind === 'video',
                          ).length,
                        })}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">
                    {onServer(r.started_at, r.device_offset_ms)}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">
                    {onServer(r.ended_at, r.device_offset_ms)}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {took === null ? '' : formatDuration(took)}
                    {s.planned_seconds !== null && (
                      <span className="block text-ink-muted">
                        {t('planned', { time: formatDuration(s.planned_seconds) })}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {Math.abs(offsetS) < 2
                      ? t('inSync')
                      : offsetS > 0
                        ? t('ahead', { time: formatDuration(offsetS) })
                        : t('behind', { time: formatDuration(-offsetS) })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      {(sensors ?? []).length > 0 && (
        <>
          <h3 className="text-body font-semibold">{t('sensorsTitle')}</h3>
          <div className="overflow-x-auto rounded-md border border-rule bg-surface">
            <table className="w-full text-dense" aria-label={t('sensorsTitle')}>
              <thead className="bg-surface-sunken text-left">
                <tr>
                  <th className="px-3 py-2">{t('step')}</th>
                  <th className="px-3 py-2">{t('sensor')}</th>
                  <th className="px-3 py-2">{t('during')}</th>
                  <th className="px-3 py-2">{t('atEnd')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {(sensors ?? []).map((x) => (
                  <tr key={`${x.step_number}:${x.variable_key}`}>
                    <td className="px-3 py-2">
                      {stepLabel({ step_number: x.step_number, title: x.step_title })}
                    </td>
                    <td className="px-3 py-2">{x.variable_name}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {x.reading_count > 0
                        ? t('range', {
                            count: x.reading_count,
                            min: String(x.min_value),
                            max: String(x.max_value),
                            mean: String(x.mean_value),
                            unit: x.unit ?? '',
                          })
                        : t('noReadings')}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {x.value_at_end === null
                        ? t('noReadings')
                        : t('at', {
                            value: String(x.value_at_end),
                            unit: x.unit ?? '',
                            gap: String(Math.round(Number(x.seconds_from_end ?? 0) * 10) / 10),
                          })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-dense text-ink-muted">{t('sensorsHelp')}</p>
        </>
      )}
    </section>
  );
}
