import { getFormatter, getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/badge';
import { createClient } from '@/lib/supabase/server';
import { RunEquipmentScanner } from './run-equipment-scanner';

/**
 * The machines on a run, the sensor kit included (ADR 0009): which device recorded the run, its QR
 * code, whether it was calibrated when it was put on the run, and how it was scanned. The company
 * scans more on until the run is verified.
 */
export async function RunEquipment({ runId, canAttach }: { runId: string; canAttach: boolean }) {
  const t = await getTranslations('Work.runEquipment');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data } = await supabase
    .from('run_equipment')
    .select(
      'equipment_id, scan_method, calibrated, attached_at, equipment ( name, model, owner, label_code )',
    )
    .eq('run_id', runId)
    .order('attached_at');
  const rows = data ?? [];
  if (rows.length === 0 && !canAttach) return null;
  return (
    <section aria-labelledby="run-equipment" className="flex flex-col gap-3">
      <h2 id="run-equipment" className="text-title font-semibold">
        {t('title')}
      </h2>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      {rows.length === 0 ? (
        <p className="text-body text-ink-muted">{t('none')}</p>
      ) : (
        <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
          {rows.map((r) => (
            <li
              key={r.equipment_id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <span className="flex flex-col">
                <span className="text-body">
                  {[r.equipment?.name, r.equipment?.model].filter(Boolean).join(' ')}
                </span>
                <span className="text-dense text-ink-muted">
                  <span className="font-mono">{r.equipment?.label_code}</span> ·{' '}
                  {r.equipment?.owner === 'tenkara' ? t('tenkaraKit') : t('companyOwned')} ·{' '}
                  {t(r.scan_method === 'camera' ? 'scanned' : 'typed', {
                    time: format.dateTime(new Date(r.attached_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
                </span>
              </span>
              <Badge tone={r.calibrated ? 'ok' : 'warn'}>
                {r.calibrated ? t('calibrated') : t('notCalibrated')}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {canAttach && <RunEquipmentScanner runId={runId} />}
    </section>
  );
}
