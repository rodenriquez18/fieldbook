import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Batch sheet and material lots (decision 0006, Ben's "work orders"): the run's work order shows
 * the recipe for its condition and the process steps; production records the amount charged and
 * the lot of every ingredient (a received lot or a typed one), a charge outside tolerance needs a
 * note, the printed sheet shows lineage to the receipt, a charge is corrected with a reason, and
 * another company can't open the sheet. A designer adds an ingredient to a new draft version.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('work order, charges with lots, correction and the designer recipe', async ({
  browser,
}, testInfo) => {
  const lot = `046-${randomUUID().slice(0, 6)}`;
  const program = await copyProgram000({
    recipe: {
      ingredients: [
        { key: 'resin', name: 'Resin', unit: 'kg', quantity: 10, tolerance_pct: 2 },
        { key: 'solvent', name: 'Solvent', unit: 'L', quantity: 4 },
      ],
      steps: ['Charge the resin and mix 10 min at 800 rpm', 'Add the solvent slowly'],
      formula: { C2: { resin: 12 } },
    },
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
  must(
    await opApi.rpc('record_material_receipt', {
      p_org: program.orgId,
      p: {
        source: 'supplier',
        supplier_name: 'Synthetic Chem Co',
        material_name: 'Resin',
        lot_number: lot,
        quantity: '25',
        unit: 'kg',
        received_on: '2026-12-01',
        condition: 'conforming',
      },
    }),
    'receipt',
  );

  // The work order before production: the condition's amount and the steps.
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  await page.getByRole('link', { name: 'Batch sheet (work order)' }).click();
  await expect(page.getByRole('heading', { name: /Batch sheet · R001/ })).toBeVisible();
  await expect(page.getByTestId('charge-resin')).toContainText('12 kg');
  await expect(page.getByTestId('charge-resin')).toContainText('To fill in at production');
  await expect(page.getByText('Charge the resin and mix 10 min at 800 rpm')).toBeVisible();
  await page.getByRole('link', { name: 'Back to the run' }).click();

  // Production with charges: outside tolerance needs a note.
  await page.getByLabel('Actual Cure temperature').fill('25');
  await page.getByLabel('Actual Humidity exposure').fill('90');
  await page.getByLabel('Actual Coating thickness').fill('100');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await expect(page.getByText('formula 12 kg ± 2 %')).toBeVisible();
  await page.getByLabel('Amount of Resin charged (kg)').fill('13');
  await page.getByLabel('Lot of Resin').selectOption({ label: `${lot} · Resin · 2026-12-01` });
  await page.getByLabel('Amount of Solvent charged (L)').fill('4');
  await page.getByLabel('Lot number of Solvent').fill('SOLV-1');
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByRole('alert').first()).toContainText('outside the formula tolerance');
  await page.getByLabel('Note for Resin').fill('Extra resin to reach viscosity');
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();

  // The sheet after production: charged amounts, lots and lineage to the receipt.
  await page.getByRole('link', { name: 'Batch sheet (work order)' }).click();
  const resin = page.getByTestId('charge-resin');
  await expect(resin).toContainText('13 kg');
  await expect(resin).toContainText(lot);
  await expect(resin).toContainText('Outside tolerance');
  await expect(resin).toContainText('From Synthetic Chem Co, received 2026-12-01');
  const solvent = page.getByTestId('charge-solvent');
  await expect(solvent).toContainText('SOLV-1');
  await expect(solvent).toContainText('Lot typed, no receipt');

  // A correction, with a reason.
  await solvent.getByRole('button', { name: 'Correct Solvent' }).click();
  await solvent.getByLabel('Amount of Solvent charged (L)').fill('4.2');
  await solvent.getByLabel('Lot number of Solvent').fill('SOLV-2');
  await solvent.getByRole('button', { name: 'Save correction' }).click();
  await expect(solvent.getByRole('alert')).toContainText('reason');
  await solvent.getByLabel('Reason for the correction').fill('Second drum, misread label');
  await solvent.getByRole('button', { name: 'Save correction' }).click();
  await expect(solvent).toContainText('SOLV-2');
  await expect(page.getByText('1 correction')).toBeVisible();
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'batch-sheet');

  // Another company can't open this run's sheet.
  const stranger = await createMember(['operator']);
  const other = await (await browser.newContext()).newPage();
  await signInAs(other, stranger.email, '/today');
  const res = await other.goto(`/runs/${program.runId}/batch-sheet`);
  expect(res?.status()).toBe(404);

  // The designer sees the recipe and adds an ingredient to a new draft version.
  const designer = await createMember(['program_designer'], 'datafield');
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}/design`);
  const recipe = des.getByRole('region', { name: 'Batch sheet: recipe and process steps' });
  await expect(recipe).toContainText('Resin');
  await expect(recipe.getByRole('button', { name: 'Add ingredient' })).toHaveCount(0);
  await des.getByRole('button', { name: 'Start version 2' }).click();
  await expect(recipe.getByRole('button', { name: 'Add ingredient' })).toBeVisible();
  await recipe.getByLabel('Key', { exact: true }).fill('pigment');
  await recipe.getByLabel('Name', { exact: true }).fill('Pigment');
  await recipe.getByLabel('Unit', { exact: true }).fill('kg');
  await recipe.getByLabel('Amount per batch').fill('0.5');
  await recipe.getByRole('button', { name: 'Add ingredient' }).click();
  await expect(recipe.getByLabel('C2: Pigment')).toBeVisible();
  await recipe.getByLabel('C2: Pigment').fill('0.8');
  await recipe
    .locator('form')
    .filter({ has: des.getByLabel('C2: Pigment') })
    .getByRole('button', { name: 'Set' })
    .click();
  await des.reload();
  await expect(recipe.getByLabel('C2: Pigment')).toHaveValue('0.8');
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(des, testInfo, 'design-recipe');
});
