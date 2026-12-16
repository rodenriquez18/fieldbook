import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Check, Hidden, Select, TextArea, TextInput } from '@/components/design/inputs';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { managedCompanies } from '@/lib/auth/permissions';
import { requireActiveUser } from '@/lib/auth/session';
import {
  recordCalibration,
  recordDeviceCheck,
  requestField,
  saveCapabilities,
  setLocationConsent,
  saveEquipment,
  signOffSafety,
} from '@/lib/manufacturers/actions';
import { calibrationState, ITEM_TONE, QUAL_TONE } from '@/lib/manufacturers/labels';
import { CertificateUpload } from '@/components/work/certificate-upload';
import { createClient } from '@/lib/supabase/server';
import { DeviceTest } from '@/components/work/device-test';

/**
 * The manufacturer's own records (spec: Manufacturer qualification > capability profile, device
 * and connectivity check): kept up to date by the company owner or a supervisor. The database
 * re-checks qualifications whenever these change (re-qualification).
 */
const REQUEST_TONE = { open: 'warn', accepted: 'ok', declined: 'neutral' } as const;

export default async function CompanyPage() {
  const user = await requireActiveUser();
  const company = managedCompanies(user)[0];
  if (!company) notFound();
  const org = company.organizationId;
  const t = await getTranslations('Company');
  const m = await getTranslations('Manufacturers');
  const eq = await getTranslations('Equipment');
  const c = await getTranslations('Compliance');
  const format = await getFormatter();
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const [
    { data: caps },
    { data: equipment },
    { data: checks },
    { data: deviceTests },
    { data: quals },
    { data: agreements },
    { data: backlogs },
    { data: assigned },
    { data: requests },
  ] = await Promise.all([
    supabase.from('manufacturer_capabilities').select('*').eq('organization_id', org).maybeSingle(),
    supabase
      .from('equipment')
      .select(
        'id, name, model, serial_number, capacity, precision, owner, approved_equipment_id, calibration_certificate, calibration_valid_until, calibrations ( id, calibrated_on, valid_until, certificate, certificate_file_name, certificate_received_at, created_at )',
      )
      .eq('organization_id', org)
      .is('retired_at', null)
      .order('name'),
    supabase
      .from('device_checks')
      .select('*')
      .eq('organization_id', org)
      .order('checked_at', { ascending: false })
      .limit(1),
    // Measured device tests (spec: "test capture and upload from the actual work areas").
    supabase
      .from('device_tests')
      .select(
        'id, area, area_label, device, camera_ok, upload_ok, upload_kbps, latency_ms, tested_at, profiles ( full_name, email )',
      )
      .eq('organization_id', org)
      .order('tested_at', { ascending: false })
      .limit(20),
    supabase
      .from('program_qualifications')
      .select(
        'id, status, program_id, programs ( code, name ), qualification_items ( id, label, kind, status, requirement )',
      )
      .eq('organization_id', org),
    supabase
      .from('agreements')
      .select('id, program_id, version, withdrawn_at, agreement_acceptances ( accepted_at )')
      .eq('organization_id', org)
      .order('version', { ascending: false }),
    // Phones and tablets holding unsent work for people in this company (spec: Saved vs received).
    supabase
      .from('device_backlogs')
      .select(
        'user_id, device_id, device_label, unsent_count, oldest_saved_at, reported_at, profiles ( email, full_name )',
      )
      .gt('unsent_count', 0)
      .order('oldest_saved_at'),
    supabase
      .from('assignments')
      .select(
        'id, program_id, location_consent_at, closed_early_on, closed_early_reason, programs ( code, name, require_location )',
      )
      .eq('organization_id', org),
    supabase
      .from('field_requests')
      .select('id, field_name, reason, status, response, created_at, programs ( code )')
      .eq('organization_id', org)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);
  const programOptions = [
    ...new Map(
      (assigned ?? []).map((a) => [
        a.program_id,
        { value: a.program_id, label: `${a.programs?.code ?? ''} · ${a.programs?.name ?? ''}` },
      ]),
    ).values(),
  ];
  const check = checks?.[0];
  // A test passed in both the production and the storage area pre-ticks the check's boxes.
  const tests = deviceTests ?? [];
  const testedIn = (ok: (x: (typeof tests)[number]) => boolean) =>
    ['production', 'storage'].every((a) => tests.some((x) => x.area === a && ok(x)));
  const captureTested = testedIn((x) => x.camera_ok);
  const uploadTested = testedIn((x) => x.upload_ok);
  const checkPassed =
    check &&
    check.camera_available &&
    check.test_capture_ok &&
    check.test_upload_ok &&
    check.production_signal !== 'none' &&
    check.storage_signal !== 'none';
  const lines = (v: readonly string[] | undefined) => (v ?? []).join('\n');
  const signals = (['good', 'weak', 'none'] as const).map((v) => ({
    value: v,
    label: t(`signal.${v}`),
  }));

  return (
    <>
      <PageHeader title={t('title')} />
      <div className="flex max-w-[960px] flex-col gap-8 px-4 py-6 md:px-8">
        <Link
          prefetch={false}
          href="/company/payments"
          className="self-start text-body font-medium text-accent underline"
        >
          {t('paymentsLink')}
        </Link>
        <Link
          prefetch={false}
          href="/compliance"
          className="self-start text-body font-medium text-accent underline"
        >
          {c('link')}
        </Link>
        <p className="text-body text-ink-muted">
          {company.organizationName} · {t('intro')}
        </p>

        {(assigned ?? [])
          .filter((a) => a.closed_early_on)
          .map((a) => (
            <p
              key={a.id}
              role="status"
              className="rounded-md border border-warn bg-warn-tint p-4 text-body"
            >
              {t('closedEarly', {
                program: `${a.programs?.code ?? ''} · ${a.programs?.name ?? ''}`,
                date: format.dateTime(new Date(`${a.closed_early_on}T12:00:00`), {
                  dateStyle: 'medium',
                }),
                reason: a.closed_early_reason ?? '',
              })}
            </p>
          ))}

        {(backlogs ?? []).length > 0 && (
          <section aria-labelledby="unsent" className="flex flex-col gap-3">
            <h2 id="unsent" className="text-title font-semibold">
              {t('unsent')}
            </h2>
            <p className="text-dense text-ink-muted">{t('unsentHelp')}</p>
            <ul className="divide-y divide-rule rounded-md border border-warn bg-surface">
              {(backlogs ?? []).map((b) => (
                <li key={`${b.user_id}-${b.device_id}`} className="flex flex-col gap-1 px-4 py-3">
                  <span className="text-body">
                    {t('unsentLine', {
                      name: b.profiles?.full_name || b.profiles?.email || '',
                      count: b.unsent_count,
                    })}
                  </span>
                  <span className="text-dense text-ink-muted">
                    {t('unsentSince', {
                      date: b.oldest_saved_at
                        ? format.dateTime(new Date(b.oldest_saved_at), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : '—',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="programs" className="flex flex-col gap-3">
          <h2 id="programs" className="text-title font-semibold">
            {t('programs')}
          </h2>
          {(quals ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noPrograms')}</p>
          ) : (
            (quals ?? []).map((q) => {
              const agreement = (agreements ?? []).find(
                (a) => a.program_id === q.program_id && !a.withdrawn_at,
              );
              return (
                <div
                  key={q.id}
                  className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body font-medium">
                      {q.programs?.code} · {q.programs?.name}
                    </span>
                    <Badge tone={QUAL_TONE[q.status] ?? 'neutral'}>
                      {m(`qstatus.${q.status}`)}
                    </Badge>
                  </div>
                  <ul className="flex flex-col gap-2">
                    {q.qualification_items.map((i) => (
                      <li key={i.id} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-start justify-between gap-2 text-dense">
                          <span>{i.label}</span>
                          <Badge tone={ITEM_TONE[i.status] ?? 'neutral'}>
                            {m(`istatus.${i.status}`)}
                          </Badge>
                        </div>
                        {i.requirement === 'safety' && i.status === 'open' && (
                          <ActionForm
                            action={signOffSafety}
                            submitLabel={t('signOff')}
                            variant="primary"
                          >
                            <Hidden values={{ itemId: i.id }} />
                            <p className="text-dense text-ink-muted">{t('signOffHelp')}</p>
                            <TextInput label={m('note')} name="note" />
                          </ActionForm>
                        )}
                      </li>
                    ))}
                  </ul>
                  {agreement && (
                    <Link
                      prefetch={false}
                      href={`/agreements/${agreement.id}`}
                      className="text-dense text-accent underline"
                    >
                      {t('agreement')} v{agreement.version}
                    </Link>
                  )}
                </div>
              );
            })
          )}
        </section>

        {(assigned ?? []).some((a) => a.programs?.require_location) && (
          <section aria-labelledby="photo-location" className="flex flex-col gap-3">
            <h2 id="photo-location" className="text-title font-semibold">
              {t('location.title')}
            </h2>
            <p className="text-body text-ink-muted">{t('location.intro')}</p>
            <ul className="flex flex-col gap-2">
              {(assigned ?? [])
                .filter((a) => a.programs?.require_location)
                .map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-col gap-2 rounded-md border border-rule bg-surface p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body font-medium">
                        {a.programs?.code} · {a.programs?.name}
                      </span>
                      <Badge tone={a.location_consent_at ? 'ok' : 'warn'}>
                        {a.location_consent_at ? t('location.given') : t('location.notGiven')}
                      </Badge>
                    </div>
                    {company.roles.includes('company_owner') ? (
                      <ActionForm
                        action={setLocationConsent}
                        submitLabel={
                          a.location_consent_at ? t('location.withdraw') : t('location.consent')
                        }
                        variant={a.location_consent_at ? 'secondary' : 'primary'}
                      >
                        <Hidden
                          values={{
                            assignmentId: a.id,
                            consent: a.location_consent_at ? 'false' : 'true',
                          }}
                        />
                      </ActionForm>
                    ) : (
                      <p className="text-dense text-ink-muted">{t('location.ownerOnly')}</p>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="field-requests" className="flex flex-col gap-3">
          <h2 id="field-requests" className="text-title font-semibold">
            {t('requestField.title')}
          </h2>
          <p className="text-body text-ink-muted">{t('requestField.intro')}</p>
          {programOptions.length === 0 ? (
            <p className="text-body text-ink-muted">{t('noPrograms')}</p>
          ) : (
            <ActionForm action={requestField} submitLabel={t('requestField.submit')} reset>
              <Hidden values={{ organizationId: org }} />
              <Select label={t('requestField.program')} name="programId" options={programOptions} />
              <TextInput
                label={t('requestField.fieldName')}
                name="fieldName"
                required
                maxLength={120}
              />
              <TextArea label={t('requestField.reason')} name="reason" required maxLength={2000} />
            </ActionForm>
          )}
          {(requests ?? []).length > 0 && (
            <ul className="flex flex-col gap-2">
              {(requests ?? []).map((r) => (
                <li
                  key={r.id}
                  className="flex flex-col gap-1 rounded-md border border-rule bg-surface p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body font-medium">
                      {r.field_name}{' '}
                      <span className="font-mono text-dense text-ink-muted">
                        {r.programs?.code}
                      </span>
                    </span>
                    <Badge tone={REQUEST_TONE[r.status]}>
                      {t(`requestField.status.${r.status}`)}
                    </Badge>
                  </div>
                  <p className="text-dense text-ink-muted">
                    {format.dateTime(new Date(r.created_at), { dateStyle: 'medium' })} · {r.reason}
                  </p>
                  {r.response && (
                    <p className="text-dense">
                      {t('requestField.response')}: {r.response}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="equipment" className="flex flex-col gap-3">
          <h2 id="equipment" className="text-title font-semibold">
            {t('equipment')}
          </h2>
          {(equipment ?? []).length === 0 ? (
            <p className="text-body text-ink-muted">{t('noEquipment')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
              {(equipment ?? []).map((e) => {
                const state = calibrationState(
                  e.calibration_valid_until,
                  e.calibration_certificate,
                  today,
                );
                return (
                  <li key={e.id} className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-body">
                        {e.name}
                        {e.model && ` · ${e.model}`}
                        {e.serial_number && ` · ${t('serialShort', { serial: e.serial_number })}`}
                        {e.precision && ` · ${e.precision}`}
                      </span>
                      <span
                        className={state === 'valid' ? 'text-dense text-ok' : 'text-dense text-bad'}
                      >
                        {state === 'valid'
                          ? t('calibratedUntil', { date: e.calibration_valid_until ?? '' })
                          : state === 'expired'
                            ? t('expired')
                            : t('notCalibrated')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-dense">
                      <Badge tone={e.owner === 'tenkara' ? 'info' : 'neutral'}>
                        {eq(`owner.${e.owner}`)}
                      </Badge>
                      {e.approved_equipment_id && <Badge tone="ok">{eq('onApprovedList')}</Badge>}
                      <Link
                        prefetch={false}
                        href={`/equipment/${e.id}`}
                        className="text-accent underline"
                      >
                        {eq('openRegister', { name: e.name })}
                      </Link>
                    </div>
                    {e.calibrations.length > 0 && (
                      <ul
                        aria-label={t('calibrationHistory', { name: e.name })}
                        className="text-dense text-ink-muted"
                      >
                        {[...e.calibrations]
                          .sort((a, b) => b.valid_until.localeCompare(a.valid_until))
                          .slice(0, 3)
                          .map((c) => (
                            <li key={c.id} className="flex flex-col gap-1 py-1">
                              <span>
                                {t('calibrationLine', {
                                  certificate: c.certificate,
                                  on: c.calibrated_on,
                                  until: c.valid_until,
                                })}
                                {c.certificate_received_at && (
                                  <>
                                    {' · '}
                                    <a
                                      href={`/calibrations/${c.id}/certificate`}
                                      className="text-accent underline"
                                    >
                                      {c.certificate_file_name ?? t('certificateFile')}
                                    </a>
                                  </>
                                )}
                              </span>
                              {!c.certificate_received_at && (
                                <CertificateUpload
                                  calibrationId={c.id}
                                  label={t('certificateFileFor', { certificate: c.certificate })}
                                />
                              )}
                            </li>
                          ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap items-end gap-3">
                      <ActionForm
                        action={recordCalibration}
                        submitLabel={t('recordCalibration')}
                        reset
                      >
                        <Hidden values={{ equipmentId: e.id }} />
                        <div className="grid gap-3 md:grid-cols-3">
                          <TextInput
                            label={t('calibratedOn')}
                            name="calibrated_on"
                            type="date"
                            max={today}
                            required
                          />
                          <TextInput label={t('dueOn')} name="valid_until" type="date" required />
                          <TextInput label={t('certificate')} name="certificate" required />
                        </div>
                      </ActionForm>
                      <ActionForm
                        action={saveEquipment}
                        submitLabel={t('retire')}
                        variant="tertiary"
                      >
                        <Hidden
                          values={{ organizationId: org, equipmentId: e.id, retired: 'true' }}
                        />
                      </ActionForm>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <ActionForm action={saveEquipment} submitLabel={t('addEquipment')} reset>
            <Hidden values={{ organizationId: org }} />
            <div className="grid gap-3 md:grid-cols-3">
              <TextInput label={t('name')} name="name" required />
              <TextInput label={t('model')} name="model" />
              <TextInput label={t('serialNumber')} name="serial_number" maxLength={100} />
              <TextInput label={t('capacity')} name="capacity" />
              <TextInput label={t('precision')} name="precision" />
              <TextInput label={t('certificate')} name="calibration_certificate" />
              <TextInput label={t('validUntil')} name="calibration_valid_until" type="date" />
            </div>
          </ActionForm>
        </section>

        <section aria-labelledby="device" className="flex flex-col gap-3">
          <h2 id="device" className="text-title font-semibold">
            {t('device')}
          </h2>
          <p className="text-dense text-ink-muted">{t('deviceHelp')}</p>
          {check && (
            <p
              role="status"
              className={checkPassed ? 'text-dense text-ok' : 'text-dense text-warn'}
            >
              {t('lastCheck', {
                date: format.dateTime(new Date(check.checked_at), { dateStyle: 'medium' }),
                result: checkPassed ? t('passed') : t('gaps'),
              })}
            </p>
          )}
          <DeviceTest organizationId={org} />
          {tests.length > 0 && (
            <ul
              aria-label={t('deviceTests')}
              className="divide-y divide-rule rounded-md border border-rule bg-surface"
            >
              {tests.map((x) => (
                <li key={x.id} className="flex flex-col gap-1 px-4 py-3">
                  <span className="flex flex-wrap items-center justify-between gap-2 text-body">
                    <span>
                      {x.area === 'other'
                        ? x.area_label
                        : t(`deviceTest.area.${x.area as 'production' | 'storage'}`)}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      <Badge tone={x.camera_ok ? 'ok' : 'warn'}>
                        {x.camera_ok ? t('deviceTest.badgeCamera') : t('deviceTest.badgeNoCamera')}
                      </Badge>
                      <Badge tone={x.upload_ok ? 'ok' : 'warn'}>
                        {x.upload_kbps === null
                          ? t('deviceTest.badgeNoUpload')
                          : t('deviceTest.badgeUpload', {
                              mbps: (x.upload_kbps / 1000).toFixed(1),
                            })}
                      </Badge>
                    </span>
                  </span>
                  <span className="text-dense text-ink-muted">
                    {format.dateTime(new Date(x.tested_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                    {' · '}
                    {x.profiles?.full_name || x.profiles?.email}
                    {x.latency_ms !== null
                      ? ` · ${t('deviceTest.latency', { ms: x.latency_ms })}`
                      : ''}
                    {' · '}
                    <span className="break-all">{x.device}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {/* Re-created when tests change, so new passing tests show as ticked boxes. */}
          <ActionForm
            key={`device-${tests.length}-${captureTested}-${uploadTested}`}
            action={recordDeviceCheck}
            submitLabel={t('record')}
          >
            <Hidden values={{ organizationId: org }} />
            <div className="grid gap-3 md:grid-cols-2">
              <TextInput
                label={t('devices')}
                name="devices"
                defaultValue={check?.devices ?? ''}
                required
              />
              <TextInput
                label={t('os')}
                name="operating_systems"
                defaultValue={check?.operating_systems ?? ''}
              />
              <Select label={t('productionSignal')} name="production_signal" options={signals} />
              <Select label={t('storageSignal')} name="storage_signal" options={signals} />
              <TextInput
                label={t('photoAlternative')}
                help={t('photoAlternativeHelp')}
                name="photo_alternative"
                defaultValue={check?.photo_alternative ?? ''}
              />
            </div>
            <div className="flex flex-wrap gap-x-6">
              <Check
                label={t('camera')}
                name="camera_available"
                defaultChecked={tests.some((x) => x.camera_ok)}
              />
              <Check label={t('photoAllowed')} name="photography_allowed" />
              <Check label={t('captureOk')} name="test_capture_ok" defaultChecked={captureTested} />
              <Check label={t('uploadOk')} name="test_upload_ok" defaultChecked={uploadTested} />
            </div>
          </ActionForm>
        </section>

        <section aria-labelledby="capabilities" className="flex flex-col gap-3">
          <h2 id="capabilities" className="text-title font-semibold">
            {t('capabilities')}
          </h2>
          <ActionForm action={saveCapabilities} submitLabel={t('save')}>
            <Hidden values={{ organizationId: org }} />
            <div className="grid gap-3 md:grid-cols-2">
              <TextArea
                label={t('categories')}
                help={t('listHelp')}
                name="categories"
                defaultValue={lines(caps?.categories)}
              />
              <TextArea
                label={t('sites')}
                help={t('listHelp')}
                name="sites"
                defaultValue={lines(caps?.sites)}
              />
              <TextInput
                label={t('batchMin')}
                name="batch_min"
                inputMode="decimal"
                defaultValue={caps?.batch_min?.toString() ?? ''}
              />
              <TextInput
                label={t('batchMax')}
                name="batch_max"
                inputMode="decimal"
                defaultValue={caps?.batch_max?.toString() ?? ''}
              />
              <TextInput
                label={t('batchUnit')}
                name="batch_unit"
                defaultValue={caps?.batch_unit ?? ''}
              />
              <TextInput
                label={t('trainedStaff')}
                name="trained_staff"
                inputMode="numeric"
                defaultValue={caps?.trained_staff?.toString() ?? ''}
              />
              <TextArea
                label={t('testing')}
                help={t('listHelp')}
                name="in_house_testing"
                defaultValue={lines(caps?.in_house_testing)}
              />
              <TextArea
                label={t('storage')}
                help={t('listHelp')}
                name="storage_conditions"
                defaultValue={lines(caps?.storage_conditions)}
              />
              <TextArea
                label={t('certifications')}
                help={t('listHelp')}
                name="certifications"
                defaultValue={lines(caps?.certifications)}
              />
              <TextInput
                label={t('safetyContact')}
                name="safety_contact"
                defaultValue={caps?.safety_contact ?? ''}
              />
            </div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
