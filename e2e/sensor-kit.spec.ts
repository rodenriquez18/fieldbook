import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * The sensor kit on a run (ADR 0009): each machine carries a QR label; the operator scans (or types)
 * it onto the run, so the run keeps which logger recorded it and whether it was calibrated. Another
 * company's label is refused. The reviewer sees the kit. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('an operator puts the sensor kit on a run by its QR code', async ({ browser }, testInfo) => {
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

  const logger = must(
    await db
      .from('equipment')
      .insert({
        organization_id: program.orgId,
        name: 'Bowl temperature logger',
        model: 'TL-20',
        owner: 'tenkara',
      })
      .select('id, label_code')
      .single(),
    'logger',
  );
  const elsewhere = must(
    await db
      .from('organizations')
      .insert({
        kind: 'manufacturer',
        code: `MFR-K${Date.now().toString(36).toUpperCase().slice(-5)}`,
        name: 'Another synthetic company',
      })
      .select('id')
      .single(),
    'other org',
  );
  const theirs = must(
    await db
      .from('equipment')
      .insert({ organization_id: elsewhere.id, name: 'Their probe' })
      .select('label_code')
      .single(),
    'their probe',
  );
  expect(logger.label_code).toMatch(/^EQ-[0-9A-F]{8}$/);

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  const kit = page.getByRole('region', { name: 'Sensors and instruments on this run' });
  await expect(kit).toContainText('Nothing scanned onto this run yet.');

  // Another company's label is refused, and nothing is added.
  await kit.getByLabel('Or type the machine’s code').fill(theirs.label_code);
  await kit.getByRole('button', { name: 'Put on this run' }).click();
  await expect(kit.getByRole('alert')).toBeVisible();
  await expect(kit).toContainText('Nothing scanned onto this run yet.');

  // Its own logger's label, typed in lower case, goes on.
  await kit.getByLabel('Or type the machine’s code').fill(logger.label_code.toLowerCase());
  await kit.getByRole('button', { name: 'Put on this run' }).click();
  await expect(kit).toContainText('Bowl temperature logger TL-20');
  await expect(kit).toContainText(logger.label_code);
  await expect(kit).toContainText('Tenkara kit');
  await expect(kit).toContainText('code typed');
  await expect(kit).toContainText('Not calibrated');
  await expect(kit.getByLabel('Or type the machine’s code')).toHaveValue('');
  const rows = must(
    await db.from('run_equipment').select('scan_method').eq('run_id', program.runId),
    'rows',
  );
  expect(rows).toEqual([{ scan_method: 'typed' }]);

  // The reviewer sees the kit, read-only.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  const seen = rev.getByRole('region', { name: 'Sensors and instruments on this run' });
  await expect(seen).toContainText(logger.label_code);
  await expect(seen.getByRole('button', { name: 'Put on this run' })).toHaveCount(0);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'sensor-kit-run');
});
