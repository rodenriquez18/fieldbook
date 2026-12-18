import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000 } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * The shared parameter list (Sam's data capture catalog; ADR 0009): a designer picks "Product
 * temperature" and the new-field form opens filled with its name, key, type, stage, unit and a
 * method note with the tool, how often and the route; the designer adds it. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

test('a designer starts a field from the parameter list', async ({ browser }, testInfo) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, designer.email, `/programs/${program.programId}/design`);
  await page.getByRole('button', { name: 'Start version 2' }).click();

  const picker = page.getByRole('form', { name: 'Start from the parameter list' });
  await picker.getByLabel('Parameter').selectOption({ label: 'Product temperature (deg C)' });
  await picker.getByRole('button', { name: 'Use this parameter' }).click();
  await expect(
    page.getByText('Filled from the parameter list: Product temperature.'),
  ).toBeVisible();
  const add = page.locator('#add-variable');
  await expect(add.getByLabel('Name', { exact: true })).toHaveValue('Product temperature');
  await expect(add.getByLabel('Key', { exact: true })).toHaveValue('product_temperature');
  await expect(add.getByRole('combobox', { name: 'Unit', exact: true })).toHaveValue('°C');
  await expect(add.getByLabel('Measurement method', { exact: true })).toHaveValue(
    /Tool: Temperature probe \(RTD or thermocouple\)\. How often: Every 1 to 5 s\. Route: Gateway or controller\./,
  );
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'parameter-catalog');
  await add.getByRole('button', { name: 'Add a variable' }).click();
  await expect(page.getByRole('cell', { name: 'product_temperature' })).toBeVisible();
});
