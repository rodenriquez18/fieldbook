import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Sensor readings at each step, on one clock (Sam's protocol: does the hand-squeeze call match what
 * the sensors show; ADR 0009): a logger file's readings appear against the run's steps for the
 * reviewer; the operator notes that the logger's clock ran ahead and the readings line up again.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium');
test.skip(() => test.info().project.name !== 'desktop-chromium', 'One device is enough');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a reviewer sees what the sensors read at the hand squeeze call', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({
    runSteps: [{ instruction: 'Wet mix', title: 'Wet mix', timed: true }],
  });
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const db = admin();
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
  must(await ownerApi.rpc('commit_run', { p_run: program.runId }), 'commit');
  const opApi = await apiAs(operator.email);
  const now = Date.now();
  const { protocol_version_id: versionId } = must(
    await db.from('runs').select('protocol_version_id').eq('id', program.runId).single(),
    'run',
  );
  const step = must(
    await db
      .from('process_steps')
      .select('id, protocol_version_id')
      .eq('protocol_version_id', versionId)
      .single(),
    'step',
  );
  // The wet mix from 125 s to 57 s ago, on a phone with the right time.
  must(
    await opApi.rpc('record_run_step', {
      p_run: program.runId,
      p_step: step.id,
      p_request_id: randomUUID(),
      p_started_at: new Date(now - 125_000).toISOString(),
      p_ended_at: new Date(now - 57_000).toISOString(),
      p_values: {},
      p_device_now: new Date(now).toISOString(),
    }),
    'step',
  );
  must(
    await opApi.rpc('log_production', {
      p_run: program.runId,
      p_request_id: randomUUID(),
      p_produced_at: new Date(now).toISOString(),
      p_values: {
        cure_temperature: { value: 25 },
        humidity_exposure: { value: 90 },
        coating_thickness: { value: 100 },
        substrate: { value: 'Steel panel, 100 × 150 mm' },
      },
    }),
    'production',
  );
  // A logger file: one reading every 10 s from 150 s to 20 s ago (the value is the seconds ago).
  const logger = must(
    await db
      .from('equipment')
      .insert({ organization_id: program.orgId, name: 'Bowl probe' })
      .select('id')
      .single(),
    'logger',
  );
  const file = must(
    await db
      .from('instrument_files')
      .insert({
        run_id: program.runId,
        equipment_id: logger.id,
        storage_path: `e2e/${randomUUID()}.csv`,
        file_name: 'bowl-probe.csv',
        mime_type: 'text/csv',
        byte_size: 10,
        sha256: '0'.repeat(64),
        request_id: randomUUID(),
        status: 'parsed',
        received_at: new Date().toISOString(),
        parsed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
    'file',
  );
  const variable = must(
    await db
      .from('variables')
      .select('id')
      .eq('protocol_version_id', versionId)
      .eq('key', 'cure_temperature')
      .single(),
    'variable',
  );
  const series = must(
    await db
      .from('measurement_series')
      .insert({
        run_id: program.runId,
        variable_id: variable.id,
        instrument_file_id: file.id,
        equipment_id: logger.id,
        unit: '°C',
        reading_count: 14,
        started_at: new Date(now - 150_000).toISOString(),
        ended_at: new Date(now - 20_000).toISOString(),
        min_value: 20,
        max_value: 150,
        mean_value: 85,
      })
      .select('id')
      .single(),
    'series',
  );
  must(
    await db
      .from('readings')
      .insert(
        Array.from({ length: 14 }, (_, i) => ({
          series_id: series.id,
          read_at: new Date(now - (20 + i * 10) * 1000).toISOString(),
          value: 20 + i * 10,
        })),
      )
      .select('series_id'),
    'readings',
  );

  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  const sensors = rev.getByRole('table', { name: 'Sensors at each step' });
  await expect(sensors).toContainText('1. Wet mix');
  await expect(sensors).toContainText('7 readings: 60 to 120 °C');
  await expect(sensors).toContainText('60 °C (3');
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(rev, testInfo, 'step-sensors-review');

  // The logger ran 10 s fast: the operator notes it and the readings line up 10 s earlier.
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  await expect(page.getByTestId(`clock-${file.id}`)).toContainText('in step with the run');
  await page.getByText('Logger clock was off? (bowl-probe.csv)').click();
  await page.getByLabel('Seconds the logger was off (bowl-probe.csv)').fill('10');
  await page.getByRole('button', { name: 'Save offset' }).click();
  await expect(page.getByTestId(`clock-${file.id}`)).toContainText('10 s off');
  await rev.reload();
  await expect(sensors).toContainText('7 readings: 50 to 110 °C');
});
