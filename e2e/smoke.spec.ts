import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { captureReviewScreenshots } from './support/screenshots';

// M0-A tooling smoke test: proves the device matrix, axe and screenshots work.
// Not mapped to a QA id.
test('home page serves, is accessible, and screenshots at 3 widths', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Fieldbook' })).toBeVisible();
  await expectNoA11yViolations(page);
  if (testInfo.project.name === 'desktop-chromium') {
    await captureReviewScreenshots(page, testInfo, 'home');
  }
});
