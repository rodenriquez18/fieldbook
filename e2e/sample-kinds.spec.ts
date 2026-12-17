import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000 } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Tests per sample kind (Sam's process protocol; ADR 0009): a designer adds a kind of sample with
 * its own storage-test check-in, entered in months; the schedule shows which kind each check-in is
 * for and the month it stands for; the operator preview shows the kind. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

test('a storage-test check-in for one sample kind, entered in months', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, designer.email, `/programs/${program.programId}/design`);
  await page.getByRole('button', { name: 'Start version 2' }).click();

  await page.getByLabel('Group name').fill('Tablets for storage testing');
  await page.getByRole('button', { name: 'Add a sample group' }).click();
  await expect(page.getByText(/^Tablets for storage testing · 1 per run/)).toBeVisible();
  // The common check-ins (for every kind) cover the new kind too, so there is no warning.
  await expect(page.getByText('Sample kind never tested')).toHaveCount(0);

  await page
    .getByRole('combobox', { name: 'Sample kind' })
    .selectOption({ label: 'Tablets for storage testing' });
  await page.getByLabel('When (after production)').fill('3');
  await page.getByRole('combobox', { name: 'Unit', exact: true }).selectOption('months');
  await page.getByLabel('Window ± days').fill('7');
  await page.getByRole('button', { name: 'Add an observation' }).click();
  await expect(
    page.getByText(/Tablets for storage testing · Day 91 \(3 months\) · window ± 7/),
  ).toBeVisible();
  await expect(page.getByText(/Every sample kind · Day 0 · window/)).toBeVisible();

  // The same day for another kind is allowed; the same kind and day twice is refused.
  await page
    .getByRole('combobox', { name: 'Sample kind' })
    .selectOption({ label: 'Tablets for storage testing' });
  await page.getByLabel('When (after production)').fill('91');
  await page.getByRole('button', { name: 'Add an observation' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'sample-kinds-designer');

  // The operator preview shows the kind's own check-in.
  await page.goto(`/programs/${program.programId}/preview`);
  const section = page.getByRole('region', { name: 'Day 91 · Tablets for storage testing' });
  await expect(section).toContainText('Tablets for storage testing');
});
