import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * The device and connectivity test (spec: Manufacturer qualification, "Device and connectivity check
 * passed: test capture and upload from the actual work areas"). The company owner runs the test on
 * this device in the production area and in the storage area: the camera opens (Chromium's fake
 * camera) and 1 MB is uploaded and timed. Both results are listed, and the device check's "test
 * capture" and "test upload" boxes come pre-ticked. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

test('a measured device test in each work area pre-ticks the device check', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, owner.email, '/company');

  await expect(page.getByLabel('Test capture worked')).not.toBeChecked();
  const panel = page.getByRole('group', { name: 'Where are you?' });

  // Production area.
  await panel.getByLabel('Production area').check();
  await page.getByRole('button', { name: 'Run the device test' }).click();
  const status = page.getByRole('status').filter({ hasText: 'Camera works.' });
  await expect(status).toBeVisible({ timeout: 30_000 });
  await expect(status).toContainText(/Upload works: \d+\.\d Mbit\/s/);
  await expect(page.getByText('Result saved for your company.')).toBeVisible();

  // Another area must be named.
  await panel.getByLabel('Somewhere else').check();
  await page.getByRole('button', { name: 'Run the device test' }).click();
  await expect(page.getByText('Name the area you are testing in.')).toBeVisible();

  // Storage area.
  await panel.getByLabel('Storage area').check();
  await page.getByRole('button', { name: 'Run the device test' }).click();
  await expect(page.getByText('Result saved for your company.')).toBeVisible({ timeout: 30_000 });

  const list = page.getByRole('list', { name: 'Device tests' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByText('Storage area')).toBeVisible();
  await expect(list.getByText('Production area')).toBeVisible();
  await expect(list.getByText('Camera works')).toHaveCount(2);
  await expect(page.getByLabel('Test capture worked')).toBeChecked();
  await expect(page.getByLabel('Test upload worked')).toBeChecked();
  await expect(page.getByLabel('Camera available on these devices')).toBeChecked();
  await expectNoA11yViolations(page);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'device-test');
});
