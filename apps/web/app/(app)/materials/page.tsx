import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import { recordMaterialReceipt, resolveNonConforming } from '@/lib/manufacturers/actions';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';
import { isStaff } from '@/lib/work/tasks';
import { ReceiptFileUpload } from './receipt-file-upload';

/**
 * Materials (decision 0006, Ben's "inbound material lead times and receipts, and flagging damaged
 * materials as non-conforming"): what arrived, from Tenkara or a supplier, its lot and quantity,
 * expected versus actual arrival, and whether it conforms. Tenkara staff open a company with ?org=
 * and record how non-conforming material was resolved.
 */
export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string }>;
}) {
  const user = await requireActiveUser();
  const { org: orgParam } = await searchParams;
  const own = user.memberships.find((m) => m.organizationKind === 'manufacturer');
  const staff = isStaff(user);
  const org = staff && orgParam ? orgParam : own?.organizationId;
  if (!org) notFound();
  const member = user.memberships.some((m) => m.organizationId === org);
  const resolver = canDesign(datafieldRoles(user)) || datafieldRoles(user).includes('admin');
  const t = await getTranslations('Materials');
  const format = await getFormatter();
  const supabase = await createClient();
  const [{ data: company }, { data: receipts }, { data: assigned }] = await Promise.all([
    supabase.from('organizations').select('code, name').eq('id', org).maybeSingle(),
    supabase
      .from('material_receipts')
      .select(
        'id, source, supplier_name, material_name, lot_number, quantity, unit, expected_on, received_on, condition, non_conforming_reason, resolution, programs ( code ), material_receipt_files ( id, kind, file_name, received_at )',
      )
      .eq('organization_id', org)
      .order('received_on', { ascending: false })
      .limit(200),
    supabase
      .from('assignments')
      .select('program_id, programs ( code, name )')
      .eq('organization_id', org),
  ]);
  if (!company) notFound();
  const date = (d: string) => format.dateTime(new Date(`${d}T00:00:00`), { dateStyle: 'medium' });
  const daysLate = (expected: string | null, received: string) =>
    expected ? Math.round((Date.parse(received) - Date.parse(expected)) / 86_400_000) : null;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[1100px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-body text-ink-muted">
          {company.name} · {t('intro')}
        </p>

        {member && (
          <section aria-labelledby="record" className="flex flex-col gap-3">
            <h2 id="record" className="text-title font-semibold">
              {t('record')}
            </h2>
            <ActionForm action={recordMaterialReceipt} submitLabel={t('save')} reset>
              <Hidden values={{ organizationId: org }} />
              <div className="grid gap-3 md:grid-cols-3">
                <Select
                  label={t('source')}
                  name="source"
                  options={(['tenkara', 'supplier'] as const).map((s) => ({
                    value: s,
                    label: t(`sources.${s}`),
                  }))}
                />
                <TextInput label={t('supplier')} name="supplier_name" maxLength={200} />
                <Select
                  label={t('program')}
                  name="programId"
                  options={[
                    { value: '', label: t('noProgram') },
                    ...(assigned ?? []).map((a) => ({
                      value: a.program_id,
                      label: `${a.programs?.code ?? ''} · ${a.programs?.name ?? ''}`,
                    })),
                  ]}
                />
                <TextInput label={t('material')} name="material_name" required maxLength={200} />
                <TextInput label={t('lot')} name="lot_number" required maxLength={120} />
                <div className="grid grid-cols-2 gap-3">
                  <TextInput label={t('quantity')} name="quantity" inputMode="decimal" required />
                  <TextInput label={t('unit')} name="unit" required maxLength={20} />
                </div>
                <TextInput label={t('expectedOn')} name="expected_on" type="date" />
                <TextInput
                  label={t('receivedOn')}
                  name="received_on"
                  type="date"
                  max={today}
                  required
                />
                <Select
                  label={t('condition')}
                  name="condition"
                  options={(['conforming', 'non_conforming'] as const).map((c) => ({
                    value: c,
                    label: t(`conditions.${c}`),
                  }))}
                />
              </div>
              <TextArea label={t('reason')} name="non_conforming_reason" maxLength={2000} />
            </ActionForm>
          </section>
        )}

        <section aria-labelledby="receipts" className="flex flex-col gap-3">
          <h2 id="receipts" className="text-title font-semibold">
            {t('receipts')}
          </h2>
          {(receipts ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('none')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(receipts ?? []).map((r) => {
                const late = daysLate(r.expected_on, r.received_on);
                return (
                  <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body">
                        <strong>{r.material_name}</strong>{' '}
                        <span className="font-mono text-dense">
                          {t('lotShort', { lot: r.lot_number })}
                        </span>{' '}
                        ·{' '}
                        <span className="tabular-nums">
                          {r.quantity} {r.unit}
                        </span>
                        {r.programs?.code && (
                          <span className="font-mono text-dense text-ink-muted">
                            {' '}
                            · {r.programs.code}
                          </span>
                        )}
                      </span>
                      <Badge
                        tone={
                          r.condition === 'conforming' ? 'ok' : r.resolution ? 'neutral' : 'bad'
                        }
                      >
                        {r.condition === 'conforming'
                          ? t('conditions.conforming')
                          : r.resolution
                            ? t('resolved')
                            : t('conditions.non_conforming')}
                      </Badge>
                    </div>
                    <span className="text-dense text-ink-muted">
                      {r.source === 'tenkara' ? t('sources.tenkara') : r.supplier_name} ·{' '}
                      {t('receivedLine', { date: date(r.received_on) })}
                      {late !== null && ` · ${late > 0 ? t('late', { days: late }) : t('onTime')}`}
                    </span>
                    {r.non_conforming_reason && (
                      <span className="text-dense">
                        {t('problem', { reason: r.non_conforming_reason })}
                      </span>
                    )}
                    {r.resolution && (
                      <span className="text-dense">{t('resolution', { text: r.resolution })}</span>
                    )}
                    {r.material_receipt_files.filter((f) => f.received_at).length > 0 && (
                      <span className="flex flex-wrap gap-3 text-dense">
                        {r.material_receipt_files
                          .filter((f) => f.received_at)
                          .map((f) => (
                            <a
                              key={f.id}
                              href={`/receipt-files/${f.id}`}
                              className="text-accent underline"
                            >
                              {t(`files.kind.${f.kind}`)}: {f.file_name}
                            </a>
                          ))}
                      </span>
                    )}
                    {member && (
                      <ReceiptFileUpload
                        receiptId={r.id}
                        label={t('files.attachFor', {
                          material: r.material_name,
                          lot: r.lot_number,
                        })}
                      />
                    )}
                    {resolver && r.condition === 'non_conforming' && !r.resolution && (
                      <ActionForm action={resolveNonConforming} submitLabel={t('resolve')}>
                        <Hidden values={{ receiptId: r.id }} />
                        <TextInput
                          label={t('resolutionLabel')}
                          name="resolution"
                          required
                          maxLength={2000}
                        />
                      </ActionForm>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
