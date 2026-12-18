import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { requireActiveUser } from '@/lib/auth/session';
import {
  addEquipmentConstraint,
  recordMaintenance,
  removeEquipmentConstraint,
  setEquipmentRegister,
} from '@/lib/manufacturers/actions';
import { createClient } from '@/lib/supabase/server';
import { DocumentUpload } from './document-upload';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

const KINDS = ['preventive', 'repair', 'inspection', 'cleaning'] as const;

/**
 * One machine's register entry (decision 0006, compliance hub): who owns it, the Tenkara-approved
 * model it matches, the limits it works within and its maintenance log. The database decides who
 * may change what; this page offers the actions to the people who can use them.
 */
export default async function EquipmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Equipment');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: e } = await supabase
    .from('equipment')
    .select(
      'id, name, model, serial_number, organization_id, owner, approved_equipment_id, label_code, organizations ( code, name )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!e) notFound();
  const [{ data: approved }, { data: constraints }, { data: logs }, { data: docs }] =
    await Promise.all([
      supabase.from('approved_equipment').select('id, name, model, retired_at').order('name'),
      supabase
        .from('equipment_constraints')
        .select('id, parameter, unit, min_value, max_value, note')
        .eq('equipment_id', id)
        .order('parameter'),
      supabase
        .from('maintenance_logs')
        .select('id, performed_on, kind, description, performed_by')
        .eq('equipment_id', id)
        .order('performed_on', { ascending: false }),
      supabase
        .from('equipment_documents')
        .select('id, kind, title, performed_on, file_name, received_at, created_at')
        .eq('equipment_id', id)
        .not('received_at', 'is', null)
        .order('created_at', { ascending: false }),
    ]);
  const has = (k: string) => (docs ?? []).some((d) => d.kind === k);
  const staffDesigner = canDesign(datafieldRoles(user)) || datafieldRoles(user).includes('admin');
  const manager = user.memberships.some(
    (m) =>
      m.organizationId === e.organization_id &&
      (m.roles.includes('company_owner') || m.roles.includes('supervisor')),
  );
  const canEdit = manager || canDesign(datafieldRoles(user));
  const canLogMaintenance = e.owner === 'tenkara' ? staffDesigner : canEdit;
  const current = (approved ?? []).find((a) => a.id === e.approved_equipment_id);
  const today = new Date().toISOString().slice(0, 10);
  const hidden = { equipmentId: e.id };

  return (
    <>
      <PageHeader title={e.name} />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <p className="text-body text-ink-muted">
          {[
            e.model,
            e.serial_number && t('serial', { serial: e.serial_number }),
            e.organizations?.code,
          ]
            .filter(Boolean)
            .join(' · ')}
          {manager && (
            <>
              {' · '}
              <Link prefetch={false} href="/company" className="text-accent underline">
                {t('back')}
              </Link>
            </>
          )}
        </p>

        <p className="text-body">
          <span className="font-mono">{t('labelCode', { code: e.label_code })}</span> ·{' '}
          <a href={`/equipment/${e.id}/label`} className="text-accent underline">
            {t('downloadLabel')}
          </a>
        </p>

        <section aria-labelledby="register" className="flex flex-col gap-3">
          <h2 id="register" className="text-title font-semibold">
            {t('register')}
          </h2>
          <div className="flex flex-wrap gap-2">
            <Badge tone={e.owner === 'tenkara' ? 'info' : 'neutral'}>{t(`owner.${e.owner}`)}</Badge>
            <Badge tone={current && !current.retired_at ? 'ok' : 'warn'}>
              {current
                ? t('approvedAs', { name: [current.name, current.model].filter(Boolean).join(' ') })
                : t('notApproved')}
            </Badge>
          </div>
          <p className="text-dense text-ink-muted">{t(`ownerHelp.${e.owner}`)}</p>
          {canEdit && (
            <ActionForm action={setEquipmentRegister} submitLabel={t('saveRegister')}>
              <Hidden values={staffDesigner ? hidden : { ...hidden, owner: e.owner }} />
              <div className="grid gap-3 md:grid-cols-2">
                {staffDesigner && (
                  <Select
                    label={t('ownerLabel')}
                    name="owner"
                    defaultValue={e.owner}
                    options={(['partner', 'tenkara'] as const).map((o) => ({
                      value: o,
                      label: t(`owner.${o}`),
                    }))}
                  />
                )}
                <Select
                  label={t('approvedLabel')}
                  name="approvedId"
                  defaultValue={e.approved_equipment_id ?? ''}
                  options={[
                    { value: '', label: t('notOnList') },
                    ...(approved ?? [])
                      .filter((a) => !a.retired_at || a.id === e.approved_equipment_id)
                      .map((a) => ({
                        value: a.id,
                        label: [a.name, a.model].filter(Boolean).join(' · '),
                      })),
                  ]}
                />
              </div>
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="documents" className="flex flex-col gap-3">
          <h2 id="documents" className="text-title font-semibold">
            {t('documents.heading')}
          </h2>
          <p className="text-dense text-ink-muted">{t('documents.help')}</p>
          <div className="flex flex-wrap gap-2" data-testid="qualification-status">
            {(['iq', 'oq', 'pq'] as const).map((k) => (
              <Badge key={k} tone={has(k) ? 'ok' : 'warn'}>
                {t(has(k) ? 'documents.onFile' : 'documents.missing', {
                  kind: t(`documents.short.${k}`),
                })}
              </Badge>
            ))}
          </div>
          {(docs ?? []).length > 0 && (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(docs ?? []).map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-body"
                >
                  <span>
                    <Badge tone="neutral">{t(`documents.kind.${d.kind}`)}</Badge>{' '}
                    <a href={`/equipment-documents/${d.id}`} className="text-accent underline">
                      {d.title}
                    </a>
                  </span>
                  {d.performed_on && (
                    <span className="text-dense text-ink-muted">
                      {format.dateTime(new Date(`${d.performed_on}T00:00:00`), {
                        dateStyle: 'medium',
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && <DocumentUpload equipmentId={e.id} />}
        </section>

        <section aria-labelledby="constraints" className="flex flex-col gap-3">
          <h2 id="constraints" className="text-title font-semibold">
            {t('constraints')}
          </h2>
          <p className="text-dense text-ink-muted">{t('constraintsHelp')}</p>
          {(constraints ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noConstraints')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(constraints ?? []).map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-body"
                >
                  <span>
                    <strong>{c.parameter}</strong>{' '}
                    <span className="tabular-nums">
                      {c.min_value !== null && c.max_value !== null
                        ? t('range', { min: c.min_value, max: c.max_value, unit: c.unit })
                        : c.min_value !== null
                          ? t('atLeast', { min: c.min_value, unit: c.unit })
                          : c.max_value !== null
                            ? t('atMost', { max: c.max_value, unit: c.unit })
                            : ''}
                    </span>
                    {c.note && <span className="text-dense text-ink-muted"> · {c.note}</span>}
                  </span>
                  {canEdit && (
                    <ActionForm
                      action={removeEquipmentConstraint}
                      submitLabel={t('remove')}
                      variant="tertiary"
                    >
                      <Hidden values={{ ...hidden, constraintId: c.id }} />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <ActionForm action={addEquipmentConstraint} submitLabel={t('addConstraint')} reset>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-4">
                <TextInput label={t('parameter')} name="parameter" required maxLength={120} />
                <TextInput label={t('min')} name="min_value" inputMode="decimal" />
                <TextInput label={t('max')} name="max_value" inputMode="decimal" />
                <TextInput label={t('unit')} name="unit" maxLength={40} />
              </div>
              <TextInput label={t('note')} name="note" maxLength={500} />
            </ActionForm>
          )}
        </section>

        <section aria-labelledby="maintenance" className="flex flex-col gap-3">
          <h2 id="maintenance" className="text-title font-semibold">
            {t('maintenance')}
          </h2>
          {(logs ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noMaintenance')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(logs ?? []).map((l) => (
                <li key={l.id} className="flex flex-col gap-1 px-4 py-2">
                  <span className="text-body">
                    <Badge tone="neutral">{t(`kind.${l.kind}`)}</Badge> {l.description}
                  </span>
                  <span className="text-dense text-ink-muted">
                    {format.dateTime(new Date(`${l.performed_on}T00:00:00`), {
                      dateStyle: 'medium',
                    })}
                    {l.performed_by && ` · ${l.performed_by}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canLogMaintenance ? (
            <ActionForm action={recordMaintenance} submitLabel={t('logMaintenance')} reset>
              <Hidden values={hidden} />
              <div className="grid gap-3 md:grid-cols-3">
                <TextInput
                  label={t('performedOn')}
                  name="performed_on"
                  type="date"
                  max={today}
                  required
                />
                <Select
                  label={t('kindLabel')}
                  name="kind"
                  options={KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
                />
                <TextInput label={t('performedBy')} name="performed_by" maxLength={200} />
              </div>
              <TextArea label={t('description')} name="description" required maxLength={2000} />
            </ActionForm>
          ) : (
            e.owner === 'tenkara' && (
              <p className="text-dense text-ink-muted">{t('tenkaraMaintains')}</p>
            )
          )}
        </section>
      </div>
    </>
  );
}
