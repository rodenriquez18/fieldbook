import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/server';

/** One row of the shared parameter list (Sam's data capture catalog; ADR 0009). */
export interface CatalogParameter {
  id: string;
  name: string;
  suggested_key: string;
  tool: string;
  entered_by: string;
  unit_text: string;
  frequency: string;
  route: string;
  suggested_unit: string | null;
  suggested_type: string;
  suggested_stage: string;
  suggested_role: string;
}

/**
 * A new field filled from a catalog parameter: its name, a key, the suggested type, stage, role and
 * unit (only where the app knows the unit), and a method note with the tool, how often and the
 * route. The designer sets targets and limits.
 */
export function fromCatalog(p: CatalogParameter, fieldCount: number) {
  const method = [
    p.tool && `Tool: ${p.tool}.`,
    p.entered_by && `Entered by: ${p.entered_by}.`,
    p.unit_text && !p.suggested_unit && `Unit or format: ${p.unit_text}.`,
    p.frequency && `How often: ${p.frequency}.`,
    p.route && `Route: ${p.route}.`,
  ]
    .filter(Boolean)
    .join(' ');
  return {
    id: '',
    key: p.suggested_key,
    name: p.name,
    role: p.suggested_role,
    data_type: p.suggested_type,
    unit: p.suggested_unit,
    alternative_units: [],
    stage: p.suggested_stage,
    target: null,
    tolerance: null,
    levels: null,
    choices: null,
    expected_min: null,
    expected_max: null,
    hard_min: null,
    hard_max: null,
    method,
    sort_order: (fieldCount + 1) * 10,
    config: {},
  };
}

/**
 * Pick a parameter from the shared list (batch and continuous processes, grouped as in Sam's
 * document) to start a new field: the same names, units and methods across programs, so datasets
 * from different factories line up.
 */
export async function ParameterPicker({
  programId,
  chosen,
}: {
  programId: string;
  chosen: string | null;
}) {
  const t = await getTranslations('Design.catalog');
  const supabase = await createClient();
  const { data } = await supabase
    .from('parameter_catalog')
    .select('id, process, section, name, unit_text')
    .order('process')
    .order('sort_order');
  const rows = data ?? [];
  if (rows.length === 0) return null;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const g = `${t(`process.${r.process as 'batch' | 'continuous'}`)}: ${r.section}`;
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  return (
    <form
      method="get"
      action={`/programs/${programId}/design#add-variable`}
      className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-3"
      aria-labelledby="catalog-title"
    >
      <h3 id="catalog-title" className="text-body font-semibold">
        {t('title')}
      </h3>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-dense font-medium text-ink">
          {t('label')}
          <select
            name="param"
            defaultValue={chosen ?? ''}
            className="h-12 w-full max-w-full min-w-0 truncate rounded-sm border border-rule-strong bg-surface px-3 text-body font-normal lg:h-11"
            required
          >
            <option value="">{t('choose')}</option>
            {[...groups.entries()].map(([g, items]) => (
              <optgroup key={g} label={g}>
                {items.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.unit_text ? `${r.name} (${r.unit_text})` : r.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <Button type="submit" variant="secondary" size="dense">
          {t('use')}
        </Button>
      </div>
    </form>
  );
}
