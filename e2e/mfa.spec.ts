import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { createMember, signInAs } from './support/auth';
import { nextTotpStep, totp } from './support/totp';

// M2.2 MFA (spec: invite-only access, rule 4): admins and payment approvers need a second factor.

test('an admin must set up an authenticator app before using Fieldbook', async ({ page }) => {
  const admin = await createMember(['admin'], 'datafield');
  await signInAs(page, admin.email);
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // Every app page sends them back here until MFA is done.
  await page.goto('/tasks');
  await expect(page).toHaveURL(/\/mfa$/);

  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { level: 1, name: "Today's work" })).toBeVisible();
});

test('a wrong code is refused with a plain message', async ({ page }) => {
  const admin = await createMember(['admin'], 'datafield');
  await signInAs(page, admin.email);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  await expect(page.getByTestId('totp-secret')).toBeVisible();
  await page.getByLabel('6-digit code').fill('000000');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('That code is not right.')).toBeVisible();
  await expect(page).toHaveURL(/\/mfa$/);
});

test('on later sign-ins the admin enters a code from the same app', async ({ page }) => {
  // Waits for the authenticator's next 30-second step, so it needs more than the 30 s default.
  test.setTimeout(90_000);
  const admin = await createMember(['admin'], 'datafield');
  await signInAs(page, admin.email);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);

  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  await signInAs(page, admin.email);
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Enter your code' })).toBeVisible();
  await nextTotpStep();
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
});

test('operators are not asked for a second factor', async ({ page }) => {
  const operator = await createMember(['operator']);
  await signInAs(page, operator.email);
  await expect(page).toHaveURL(/\/today$/);
});
