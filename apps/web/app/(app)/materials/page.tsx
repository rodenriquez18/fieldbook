import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import {
  answerSupplyRequest,
  markSupplyDelivered,
  receiveShipment,
  recordMaterialReceipt,
  recordShipment,
  requestSupplies,
  resolveNonConforming,
} from '@/lib/manufacturers/actions';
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
  searchParams: Promise<{ org?: string; month?: string }>;
}) {
  const user = await requireActiveUser();
  const { org: orgParam, month: monthParam } = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(monthParam ?? '')
    ? (monthParam as string)
    : new Date().toISOString().slice(0, 7);
  const own = user.memberships.find((m) => m.organizationKind === 'manufacturer');
  const staff = isStaff(user);
  const org = staff && orgParam ? orgParam : own?.organizationId;
  if (!org) notFound();
  const member = user.memberships.some((m) => m.organizationId === org);
  const resolver = canDesign(datafieldRoles(user)) || datafieldRoles(user).includes('admin');
  const t = await getTranslations('Materials');
  const format = await getFormatter();
  const supabase = await createClient();
  const [
    { data: company },
    { data: receipts },
    { data: assigned },
    { data: requests },
    { data: shipments },
    { data: samples },
    { data: log },
  ] = await Promise.all([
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
    supabase
      .from('supply_requests')
      .select(
        'id, item, quantity, unit, needed_by, note, status, response, carrier, tracking_number, shipped_on, created_at, programs ( code )',
      )
      .eq('organization_id', org)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('shipments')
      .select(
        'id, destination, carrier, tracking_number, shipped_on, received_on, shipment_samples ( samples ( code ) )',
      )
      .eq('organization_id', org)
      .order('shipped_on', { ascending: false })
      .limit(100),
    supabase
      .from('samples')
      .select('id, code, status, runs!inner ( assignments!inner ( organization_id ) )')
      .eq('runs.assignments.organization_id', org)
      .in('status', ['awaiting_label', 'active'])
      .order('code')
      .limit(300),
    supabase.rpc('shipping_receiving_log', { p_org: org, p_month: `${month}-01` }),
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

        <section aria-labelledby="supplies" className="flex flex-col gap-3">
          <h2 id="supplies" className="text-title font-semibold">
            {t('supplies.title')}
          </h2>
          {member && (
            <ActionForm action={requestSupplies} submitLabel={t('supplies.request')} reset>
              <Hidden values={{ organizationId: org }} />
              <div className="grid gap-3 md:grid-cols-4">
                <TextInput label={t('supplies.item')} name="item" required maxLength={200} />
                <TextInput label={t('quantity')} name="quantity" inputMode="decimal" required />
                <TextInput label={t('unit')} name="unit" required maxLength={20} />
                <TextInput label={t('supplies.neededBy')} name="needed_by" type="date" />
              </div>
              <TextInput label={t('supplies.note')} name="note" maxLength={2000} />
            </ActionForm>
          )}
          {(requests ?? []).length > 0 && (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(requests ?? []).map((r) => (
                <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body">
                      <strong>{r.item}</strong>{' '}
                      <span className="tabular-nums">
                        {r.quantity} {r.unit}
                      </span>
                      {r.needed_by && (
                        <span className="text-dense text-ink-muted">
                          {' '}
                          · {t('supplies.by', { date: date(r.needed_by) })}
                        </span>
                      )}
                    </span>
                    <Badge
                      tone={
                        r.status === 'declined'
                          ? 'bad'
                          : r.status === 'delivered'
                            ? 'ok'
                            : r.status === 'requested'
                              ? 'warn'
                              : 'info'
                      }
                    >
                      {t(`supplies.status.${r.status}`)}
                    </Badge>
                  </div>
                  {(r.carrier || r.response) && (
                    <span className="text-dense text-ink-muted">
                      {[
                        r.response,
                        r.carrier &&
                          `${r.carrier}${r.tracking_number ? ` ${r.tracking_number}` : ''}`,
                        r.shipped_on && t('supplies.shippedOn', { date: date(r.shipped_on) }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {resolver && (r.status === 'requested' || r.status === 'approved') && (
                    <ActionForm action={answerSupplyRequest} submitLabel={t('supplies.answer')}>
                      <Hidden values={{ requestId: r.id }} />
                      <div className="grid gap-3 md:grid-cols-4">
                        <Select
                          label={t('supplies.decision')}
                          name="status"
                          options={(['approved', 'shipped', 'declined'] as const)
                            .filter((x) => !(r.status === 'approved' && x === 'approved'))
                            .map((x) => ({ value: x, label: t(`supplies.status.${x}`) }))}
                        />
                        <TextInput label={t('supplies.carrier')} name="carrier" maxLength={120} />
                        <TextInput
                          label={t('supplies.tracking')}
                          name="tracking_number"
                          maxLength={120}
                        />
                        <TextInput
                          label={t('supplies.response')}
                          name="response"
                          maxLength={2000}
                        />
                      </div>
                    </ActionForm>
                  )}
                  {member && r.status === 'shipped' && (
                    <ActionForm action={markSupplyDelivered} submitLabel={t('supplies.delivered')}>
                      <Hidden values={{ requestId: r.id }} />
                      <Select
                        label={t('supplies.receipt')}
                        name="receiptId"
                        options={[
                          { value: '', label: t('supplies.chooseReceipt') },
                          ...(receipts ?? [])
                            .filter((x) => x.source === 'tenkara')
                            .map((x) => ({
                              value: x.id,
                              label: `${x.material_name} · ${t('lotShort', { lot: x.lot_number })} · ${date(x.received_on)}`,
                            })),
                        ]}
                      />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="shipments" className="flex flex-col gap-3">
          <h2 id="shipments" className="text-title font-semibold">
            {t('shipments.title')}
          </h2>
          {member && (
            <ActionForm action={recordShipment} submitLabel={t('shipments.save')} reset>
              <Hidden values={{ organizationId: org }} />
              <div className="grid gap-3 md:grid-cols-4">
                <TextInput
                  label={t('shipments.destination')}
                  name="destination"
                  required
                  maxLength={200}
                />
                <TextInput label={t('supplies.carrier')} name="carrier" required maxLength={120} />
                <TextInput label={t('supplies.tracking')} name="tracking_number" maxLength={120} />
                <TextInput
                  label={t('shipments.shippedOn')}
                  name="shipped_on"
                  type="date"
                  max={today}
                />
              </div>
              <Select
                label={t('shipments.samples')}
                name="samples"
                multiple
                options={(samples ?? []).map((x) => ({ value: x.id, label: x.code }))}
              />
            </ActionForm>
          )}
          {(shipments ?? []).length > 0 && (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(shipments ?? []).map((x) => (
                <li key={x.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body">
                      {x.destination} · {x.carrier}
                      {x.tracking_number && (
                        <span className="font-mono text-dense"> {x.tracking_number}</span>
                      )}
                    </span>
                    <Badge tone={x.received_on ? 'ok' : 'info'}>
                      {x.received_on
                        ? t('shipments.received', { date: date(x.received_on) })
                        : t('shipments.inTransit')}
                    </Badge>
                  </div>
                  <span className="text-dense text-ink-muted">
                    {t('shipments.shippedLine', { date: date(x.shipped_on) })} ·{' '}
                    <span className="font-mono">
                      {x.shipment_samples
                        .map((ss) => ss.samples?.code)
                        .filter(Boolean)
                        .join(' ')}
                    </span>
                  </span>
                  {staff && !x.received_on && (
                    <ActionForm action={receiveShipment} submitLabel={t('shipments.markReceived')}>
                      <Hidden values={{ shipmentId: x.id }} />
                      <TextInput
                        label={t('shipments.receivedOn')}
                        name="received_on"
                        type="date"
                        max={today}
                      />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="log" className="flex flex-col gap-3">
          <h2 id="log" className="text-title font-semibold">
            {t('log.title', { month })}
          </h2>
          <form className="flex flex-wrap items-end gap-3" method="get">
            {staff && orgParam && <input type="hidden" name="org" value={orgParam} />}
            <TextInput label={t('log.month')} name="month" type="month" defaultValue={month} />
            <button
              type="submit"
              className="h-12 rounded-sm border border-rule-strong bg-surface px-4 text-dense lg:h-11"
            >
              {t('log.show')}
            </button>
            <a
              href={`/materials/log?org=${org}&month=${month}`}
              className="text-dense text-accent underline"
            >
              {t('log.download')}
            </a>
          </form>
          {(log ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('log.empty')}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-rule bg-surface">
              <table aria-label={t('log.title', { month })} className="w-full text-left text-dense">
                <thead className="border-b border-rule-strong bg-surface-sunken">
                  <tr>
                    {(
                      [
                        'direction',
                        'date',
                        'what',
                        'lot',
                        'quantity',
                        'counterpart',
                        'condition',
                      ] as const
                    ).map((c) => (
                      <th key={c} scope="col" className="px-3 py-2 font-medium">
                        {t(`log.col.${c}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {(log ?? []).map((r, i) => (
                    <tr key={i} className="h-10">
                      <td className="px-3 py-1">{t(`log.dir.${r.direction}`)}</td>
                      <td className="px-3 py-1 tabular-nums">{date(r.happened_on)}</td>
                      <td className="px-3 py-1">{r.what}</td>
                      <td className="px-3 py-1 font-mono">{r.lot_or_samples}</td>
                      <td className="px-3 py-1 tabular-nums">{r.quantity}</td>
                      <td className="px-3 py-1">{r.counterpart}</td>
                      <td className="px-3 py-1">{r.condition}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
