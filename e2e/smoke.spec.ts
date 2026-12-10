import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';

// Tooling smoke test: the app serves; signed-out visitors land on an accessible sign-in page.
test('root sends signed-out visitors to an accessible sign-in page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expectNoA11yViolations(page);
});
