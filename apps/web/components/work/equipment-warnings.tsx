import { getTranslations } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';

/**
 * Where a run's targets (or its batch total) fall outside the limits of the machines its steps use
 * (decision 0006). A warning, not a block: check the machine and the settings before production.
 */
export async function EquipmentWarnings({ runId }: { runId: string }) {
  const t = await getTranslations('Work.equipmentWarnings');
  const supabase = await createClient();
  const { data } = await supabase.rpc('run_equipment_warnings', { p_run: runId });
  if (!data || data.length === 0) return null;
  return (
    <section
      aria-labelledby={`limits-${runId}`}
      className="flex flex-col gap-2 rounded-md border border-warn bg-warn-tint p-4"
    >
      <h2 id={`limits-${runId}`} className="text-body font-semibold">
        {t('title')}
      </h2>
      <ul className="flex flex-col gap-1 text-body">
        {data.map((w) => (
          <li key={`${w.equipment_id}-${w.parameter}`}>
            {w.max_value !== null && Number(w.target) > Number(w.max_value)
              ? t('above', {
                  machine: w.equipment_name,
                  parameter: w.parameter,
                  target: `${w.target} ${w.unit}`.trim(),
                  limit: `${w.max_value} ${w.unit}`.trim(),
                })
              : t('below', {
                  machine: w.equipment_name,
                  parameter: w.parameter,
                  target: `${w.target} ${w.unit}`.trim(),
                  limit: `${w.min_value} ${w.unit}`.trim(),
                })}
          </li>
        ))}
      </ul>
      <p className="text-dense text-ink-muted">{t('help')}</p>
    </section>
  );
}
