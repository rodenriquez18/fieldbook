import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';

// Tooling smoke test: the app serves, redirects to Today's work, and passes axe.
test("root redirects to Today's work, which is accessible", async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { level: 1, name: "Today's work" })).toBeVisible();
  await expectNoA11yViolations(page);
});
