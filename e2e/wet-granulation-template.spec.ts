import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';

/**
 * The wet granulation template from Sam's example protocol (ADR 0009): a designer starts a
 * synthetic program from it and gets the whole design: the hand-squeeze judgment call at its own
 * step, the timed steps, six sample kinds with storage tests to 24 months, and the note that the
 * values are estimates. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium');
test.skip(
  () => test.info().project.name !== 'desktop-chromium',
  'Creates a program; one device is enough',
);
test.setTimeout(120_000);

test('a designer starts a program from the wet granulation template', async ({ browser }) => {
  const designer = await createMember(['program_designer'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, designer.email, '/programs');
  // The template's long name never makes the page wider than a phone (regression: the select grew
  // to its longest option and pushed the form off-screen).
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByLabel('Program name').fill('Chewable antacid (synthetic e2e)');
  await page.getByLabel('Program type').selectOption('synthetic');
  await page
    .getByLabel('Start from template')
    .selectOption({ label: "Wet granulation: chewable antacid tablet (Sam's example, estimates)" });
  await page.getByRole('button', { name: 'Create program' }).click();
  await expect(page).toHaveURL(/\/programs\/[0-9a-f-]+\/design$/);

  const recipe = page.getByRole('region', { name: 'Batch sheet: recipe and process steps' });
  await expect(recipe).toContainText('Hand squeeze call');
  await expect(recipe).toContainText(
    'Records: Wet mix done (hand squeeze), What you saw and felt, How sure are you',
  );
  await expect(recipe).toContainText('Dried aluminium hydroxide gel');
  await expect(
    page.getByText(/Tablets for long storage testing · Day 730 \(24 months\)/),
  ).toBeVisible();
  await expect(page.getByText(/Wet mix · Day 0/)).toBeVisible();
  await expect(page.getByText(/fillers, amounts and settings are estimates/)).toBeVisible();
});
