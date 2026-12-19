import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * The equipment check before the first batch (ADR 0009), through the screens: a designer turns it
 * on; the operator's first check fails (the logger isn't calibrated, the required mixer isn't
 * scanned) and production is refused; after the calibration, the second check passes and
 * production is logged. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('production waits for a passed equipment check', async ({ browser }, testInfo) => {
  const db = admin();
  const model = `65 L ${randomUUID().slice(0, 4)}`;
  const approved = must(
    await db
      .from('approved_equipment')
      .insert({ name: 'High-shear mixer', model })
      .select('id')
      .single(),
    'approved',
  );
  const program = await copyProgram000({
    runSteps: [
      {
        instruction: 'Wet mix in the high-shear mixer',
        approved_equipment_id: approved.id,
        equipment_required: true,
      },
    ],
  });
  const inAMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const mixer = must(
    await db
      .from('equipment')
      .insert({
        organization_id: program.orgId,
        name: 'Mixer A',
        model: 'HSM-65',
        approved_equipment_id: approved.id,
        calibration_certificate: 'CAL-1',
        calibration_valid_until: inAMonth,
      })
      .select('id, label_code')
      .single(),
    'mixer',
  );
  const logger = must(
    await db
      .from('equipment')
      .insert({
        organization_id: program.orgId,
        name: 'Bowl logger',
        model: 'TL-20',
        owner: 'tenkara',
      })
      .select('id, label_code')
      .single(),
    'logger',
  );
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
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

  // The designer turns the check on.
  const designer = await createMember(['program_designer'], 'datafield');
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}`);
  const option = des.getByRole('region', { name: 'Equipment check before the first batch' });
  await option.getByLabel('Require an equipment check before the first batch').check();
  await option.getByRole('button', { name: 'Save equipment check setting' }).click();
  await expect(des.getByTestId('equipment-check-state')).toHaveText(
    'On: production waits for a passed equipment check',
  );

  // The operator's first check: only the logger, not calibrated.
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  const check = page.getByRole('region', { name: 'Equipment check before the first batch' });
  await check.getByLabel('Or type the machine’s code').fill(logger.label_code);
  await check.getByRole('button', { name: 'Add to the check' }).click();
  const list = check.getByRole('list', { name: 'Machines in this check' });
  await expect(list).toContainText('Bowl logger TL-20');
  await expect(list).toContainText('Not calibrated');
  await check.getByLabel('Bowl logger is showing a reading').check();
  await check.getByRole('button', { name: 'Record the equipment check' }).click();
  await expect(check).toContainText('Not passed');
  await expect(check).toContainText('Not calibrated: Bowl logger');
  await expect(check).toContainText(`Required machine not scanned: High-shear mixer ${model}`);

  // Production is refused until a check passes.
  await page.getByLabel('Actual Cure temperature').fill('26');
  await page.getByLabel('Actual Humidity exposure').fill('91');
  await page.getByLabel('Actual Coating thickness').fill('104');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByText(/passed equipment check before the first batch/)).toBeVisible();

  // The logger is calibrated; the second check scans both and passes.
  must(
    await db
      .from('equipment')
      .update({ calibration_certificate: 'CAL-2', calibration_valid_until: inAMonth })
      .eq('id', logger.id)
      .select('id'),
    'calibrate',
  );
  await page.reload();
  const again = page.getByRole('region', { name: 'Equipment check before the first batch' });
  for (const code of [logger.label_code, mixer.label_code]) {
    await again.getByLabel('Or type the machine’s code').fill(code);
    await again.getByRole('button', { name: 'Add to the check' }).click();
    await expect(again.getByRole('list', { name: 'Machines in this check' })).toContainText(code);
  }
  await again.getByLabel('Bowl logger is showing a reading').check();
  await again.getByLabel('Mixer A is showing a reading').check();
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'equipment-check');
  await again.getByRole('button', { name: 'Record the equipment check' }).click();
  await expect(again).toContainText('Passed');
  await expect(again).toContainText('2 machines, calibrated and reading');

  await page.getByLabel('Actual Cure temperature').fill('26');
  await page.getByLabel('Actual Humidity exposure').fill('91');
  await page.getByLabel('Actual Coating thickness').fill('104');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect
    .poll(async () => {
      const r = await db.from('runs').select('stage').eq('id', program.runId).single();
      return r.data?.stage;
    })
    .toBe('produced');

  // Tenkara's reviewer sees the passed check beside the run.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  const seen = rev.getByRole('region', { name: 'Equipment check before the first batch' });
  await expect(seen).toContainText('2 machines, calibrated and reading');
  await expect(seen.getByRole('button', { name: 'Record the equipment check' })).toHaveCount(0);
});
