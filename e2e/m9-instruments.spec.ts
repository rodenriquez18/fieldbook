import { expect, test, type Browser } from '@playwright/test';
import type { JobContext } from '../apps/worker/src/runner';
import { instrumentHandler } from '../apps/worker/src/jobs/instrument';
import { scheduleTick } from '../apps/worker/src/jobs/schedule';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M9 measurements and instruments, through the screens (synthetic Program 000 copy). The company
 * owner records a calibration; the operator logs production naming the thermometer used, then
 * attaches an oven logger export with a temperature spike. The worker finds the instrument has no
 * column mapping yet; a Tenkara designer maps it; the worker reads the file and the spike is shown
 * and flagged as an excursion against the 25 °C target (QA-028). The thermometer's calibration then
 * expires: the worker's sweep flags the measurement taken with it and the qualification reopens
 * (QA-047; "new runs pause" is tested in the database, 140-measurements-instruments).
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function signedIn(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  return page;
}

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Run the worker's instrument.parse job for a file, as the worker would. */
async function parse(fileId: string) {
  const ctx = {
    job: { payload: { instrument_file_id: fileId } },
    signal: new AbortController().signal,
    once: async (_: string, fn: () => Promise<void>) => {
      await fn();
      return 'done' as const;
    },
  } as unknown as JobContext;
  await instrumentHandler(admin())(ctx);
}

// The oven logger export: 25 °C with a 5-minute spike to 30 °C (target 25 ± 2 °C).
const CSV = [
  '# Oven logger OL-7 export',
  'Time,Oven temp (C),Door',
  '2026-12-14 08:00:00,25.0,closed',
  '2026-12-14 08:05:00,25.4,closed',
  '2026-12-14 08:10:00,30.0,open',
  '2026-12-14 08:15:00,25.1,closed',
  '2026-12-14 08:20:00,25.0,closed',
].join('\n');

test('calibration, instrument file, column mapping, excursion and calibration expiry', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const designer = await createMember(['program_designer'], 'datafield');
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const db = admin();
  must(
    await db
      .from('equipment')
      .insert([
        {
          organization_id: program.orgId,
          name: 'Oven logger OL-7',
          calibration_certificate: '',
          calibration_valid_until: null,
        },
        {
          organization_id: program.orgId,
          name: 'Thermometer T-1',
          calibration_certificate: 'CAL-T1',
          calibration_valid_until: day(30),
        },
      ])
      .select('id'),
    'equipment',
  );
  const equipmentId = async (name: string) =>
    must(
      await db
        .from('equipment')
        .select('id')
        .eq('organization_id', program.orgId)
        .eq('name', name)
        .single(),
      name,
    ).id;
  const logger = { id: await equipmentId('Oven logger OL-7') };
  const thermometer = { id: await equipmentId('Thermometer T-1') };
  const q = must(
    await db
      .from('program_qualifications')
      .select('id')
      .eq('program_id', program.programId)
      .eq('organization_id', program.orgId)
      .single(),
    'qualification',
  );
  must(
    await db
      .from('qualification_items')
      .insert({
        qualification_id: q.id,
        label: 'Calibration records verified',
        kind: 'hard_blocker',
        status: 'passed',
        requirement: 'calibration',
      })
      .select('id'),
    'calibration item',
  );
  const ownerApi = await apiAs(owner.email);
  const ag = must(
    await db.from('agreements').select('terms_sha256').eq('id', program.agreementId).single(),
    'agreement',
  );
  must(
    await ownerApi.rpc('accept_agreement', {
      p_agreement: program.agreementId,
      p_full_name: 'Synthetic Owner',
      p_job_title: 'Company owner',
      p_terms_sha256: ag.terms_sha256 ?? '',
      p_ip: '127.0.0.1',
      p_user_agent: 'e2e',
    }),
    'accept',
  );

  // The owner records the oven logger's calibration (it had none).
  const own = await signedIn(browser, owner.email, '/company');
  const loggerRow = own
    .getByRole('region', { name: 'Equipment' })
    .getByRole('listitem')
    .filter({ hasText: 'Oven logger OL-7' })
    .first();
  await expect(loggerRow).toContainText('No calibration certificate');
  await loggerRow.getByLabel('Calibrated on').fill(day(-1));
  await loggerRow.getByLabel('Due again on').fill(day(365));
  await loggerRow.getByLabel('Calibration certificate number').fill('CAL-OL7-001');
  await loggerRow.getByRole('button', { name: 'Record calibration' }).click();
  await expect(loggerRow).toContainText(`Calibrated until ${day(365)}`);
  await expect(loggerRow).toContainText(`CAL-OL7-001: calibrated ${day(-1)}, due ${day(365)}`);
  // The certificate file itself (spec: calibration records with a certificate file).
  await loggerRow.getByLabel('Certificate file for CAL-OL7-001 (PDF, JPEG or PNG)').setInputFiles({
    name: 'CAL-OL7-001.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% synthetic calibration certificate\n%%EOF\n'),
  });
  await loggerRow.getByRole('button', { name: 'Attach certificate file' }).click();
  const certLink = loggerRow.getByRole('link', { name: 'CAL-OL7-001.pdf' });
  await expect(certLink).toBeVisible();
  const opened = await own.request.get((await certLink.getAttribute('href')) ?? '', {
    maxRedirects: 0,
  });
  expect(opened.status()).toBe(303);
  await expectNoA11yViolations(own);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(own, testInfo, 'm9-company-equipment');
  must(await ownerApi.rpc('commit_run', { p_run: program.runId }), 'commit');

  // Production, naming the thermometer used for the cure temperature.
  const op = await signedIn(browser, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op
    .getByLabel('Instrument used for Cure temperature')
    .selectOption({ label: 'Thermometer T-1' });
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  await expect(op.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();
  await expect(op.getByText('read with Thermometer T-1')).toBeVisible();

  // The oven logger export is attached to the run.
  const files = op.getByRole('region', { name: 'Instrument files' });
  await files.getByLabel('Instrument', { exact: true }).selectOption({ label: 'Oven logger OL-7' });
  await files.getByLabel('Export file (CSV, text or Excel .xlsx)').setInputFiles({
    name: 'oven-ol7.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(CSV),
  });
  await files.getByRole('button', { name: 'Attach file' }).click();
  await expect(files.getByText('oven-ol7.csv attached. Fieldbook is reading it.')).toBeVisible({
    timeout: 30_000,
  });
  const file = must(
    await db.from('instrument_files').select('id, status').eq('run_id', program.runId).single(),
    'file',
  );
  expect(file.status).toBe('received');

  // First use of this instrument: the worker reports the columns; a designer maps them.
  await parse(file.id);
  await op.reload();
  await expect(files.getByText('Needs column mapping')).toBeVisible();
  await expect(files.getByText('Columns found: Time, Oven temp (C), Door')).toBeVisible();
  await expect(files.getByText(/Tenkara maps this instrument's columns/)).toBeVisible();

  const des = await signedIn(browser, designer.email, `/runs/${program.runId}`);
  const map = des.getByRole('region', { name: 'Map the columns of oven-ol7.csv' });
  await map.getByLabel('Time column').selectOption('Time');
  await map.getByLabel('Column “Oven temp (C)” holds').selectOption({ label: 'Cure temperature' });
  await map.getByRole('button', { name: 'Save mapping and read the file' }).click();
  await expect(map).toBeHidden({ timeout: 15_000 });
  const mapping = must(
    await db
      .from('instrument_mappings')
      .select('time_column, columns')
      .eq('equipment_id', logger.id)
      .single(),
    'mapping',
  );
  expect(mapping).toEqual({
    time_column: 'Time',
    columns: [{ column: 'Oven temp (C)', variable_key: 'cure_temperature' }],
  });

  // QA-028: the worker reads the file; the spike is an excursion against the target.
  await parse(file.id);
  await op.reload();
  // A table on wider screens, a stacked list on phones: check whichever is shown.
  const shown = (text: string) => files.getByText(text, { exact: true }).filter({ visible: true });
  await expect(files.getByText('Cure temperature').filter({ visible: true })).toBeVisible();
  await expect(shown('25–30')).toBeVisible();
  await expect(shown('25 ± 2')).toBeVisible();
  await expect(files.getByText('5.0 min').filter({ visible: true })).toBeVisible();
  await expect(shown('Excursion')).toBeVisible();
  await expect(files.getByText('Read', { exact: true })).toBeVisible();
  await expectNoA11yViolations(op);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(op, testInfo, 'm9-run-instruments');

  const rev = await signedIn(browser, reviewer.email, `/review/${program.runId}`);
  await expect(rev.getByText('Instrument reading outside tolerance')).toBeVisible();
  await expect(
    rev.getByText('Cure temperature outside 25 ± 2 °C for 5.0 min (peak 30 °C) in oven-ol7.csv'),
  ).toBeVisible();

  // QA-047: the thermometer's calibration turns out to have expired yesterday; the sweep flags the
  // measurement taken with it today and the qualification reopens.
  must(
    await db
      .from('equipment')
      .update({ calibration_valid_until: day(-1) })
      .eq('id', thermometer.id)
      .select('id'),
    'expire',
  );
  const tick = await scheduleTick(db, {});
  expect(tick.calibrations).toBeGreaterThanOrEqual(1);
  const qual = must(
    await db.from('program_qualifications').select('status').eq('id', q.id).single(),
    'qualification status',
  );
  expect(qual.status).not.toBe('passed');
  await rev.reload();
  await expect(rev.getByText('Instrument not calibrated')).toBeVisible();
  await expect(
    rev.getByText(`Cure temperature: Thermometer T-1 calibration expired ${day(-1)}`),
  ).toBeVisible();
  await own.reload();
  await expect(
    own
      .getByRole('region', { name: 'Equipment' })
      .getByRole('listitem')
      .filter({ hasText: 'Thermometer T-1' })
      .first(),
  ).toContainText('Calibration expired');
});
