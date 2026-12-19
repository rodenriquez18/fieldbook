import { getFormatter, getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { createClient } from '@/lib/supabase/server';
import { gapText } from '@/lib/work/clock-gap';
import { EquipmentCheckForm } from './equipment-check-form';

type Problem = {
  kind: 'not_calibrated' | 'no_reading' | 'missing' | 'phone_clock';
  detail: string;
};

/**
 * The equipment check before the first batch, on a run of a program that requires it (ADR 0009):
 * the latest check and what failed, and the form to check again until one passes.
 */
export async function EquipmentCheck({
  runId,
  programId,
  orgId,
  canRecord,
}: {
  runId: string;
  programId: string;
  orgId: string | null;
  canRecord: boolean;
}) {
  const supabase = await createClient();
  const { data: program } = await supabase
    .from('programs')
    .select('equipment_check_required')
    .eq('id', programId)
    .maybeSingle();
  if (!program?.equipment_check_required || !orgId) return null;
  const t = await getTranslations('Work.equipmentCheck');
  const format = await getFormatter();
  const { data: checks } = await supabase
    .from('equipment_checks')
    .select(
      'id, passed, problems, recorded_at, device_offset_ms, equipment_check_items ( equipment_id )',
    )
    .eq('program_id', programId)
    .eq('organization_id', orgId)
    .order('recorded_at', { ascending: false });
  const passed = (checks ?? []).find((c) => c.passed);
  const latest = (checks ?? [])[0];
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section aria-labelledby="equipment-check" className="flex flex-col gap-3">
      <h2 id="equipment-check" className="text-title font-semibold">
        {t('title')}
      </h2>
      {passed ? (
        <p className="flex flex-wrap items-center gap-2 text-body">
          <Badge tone="ok">{t('passed')}</Badge>
          {t('passedOn', {
            time: when(passed.recorded_at),
            count: passed.equipment_check_items.length,
          })}
        </p>
      ) : (
        <>
          <p className="text-dense text-ink-muted">{t('help')}</p>
          {latest && (
            <div className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4">
              <p className="flex flex-wrap items-center gap-2 text-body">
                <Badge tone="warn">{t('failed')}</Badge>
                {t('failedOn', { time: when(latest.recorded_at) })}
              </p>
              <ul className="list-disc pl-5 text-body">
                {(latest.problems as Problem[]).map((p, i) => (
                  <li key={i}>
                    {t(`problem.${p.kind}`, {
                      detail:
                        p.kind === 'phone_clock' && latest.device_offset_ms !== null
                          ? t(latest.device_offset_ms > 0 ? 'fast' : 'slow', {
                              gap: gapText(latest.device_offset_ms),
                            })
                          : p.detail,
                    })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {canRecord && <EquipmentCheckForm runId={runId} />}
        </>
      )}
    </section>
  );
}
