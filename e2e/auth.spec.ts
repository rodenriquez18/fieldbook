import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, createMember, firstLink, latestEmailTo, signInAs } from './support/auth';

// M2.2/M2.3: invite-only magic-link sign-in, protected pages, active-session enforcement (QA-003).

test('signed-out visitors are sent to sign in, keeping where they were going', async ({ page }) => {
  await page.goto('/tasks');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Ftasks$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expectNoA11yViolations(page);
});

test('magic link by email signs in and returns to the requested page', async ({ page }) => {
  const member = await createMember(['operator']);
  await page.goto('/sign-in?next=%2Fsamples');
  await page.getByLabel('Email address').fill(member.email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await expect.poll(() => latestEmailTo(member.email), { timeout: 15_000 }).not.toBeNull();
  const mail = await latestEmailTo(member.email);
  if (!mail) throw new Error('sign-in email not received');
  expect(mail.subject).toBe('Your Fieldbook sign-in link');
  await page.goto(firstLink(mail.html));
  await expect(page).toHaveURL(/\/samples$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Samples' })).toBeVisible();
});

test('an unknown address gets the same answer and no email (no account discovery)', async ({
  page,
}) => {
  const email = `nobody-${Date.now()}@example.test`;
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await latestEmailTo(email)).toBeNull();
  const { data } = await admin().auth.admin.listUsers();
  expect(data.users.some((u) => u.email === email)).toBe(false);
});

test('a used or forged link is refused', async ({ page }) => {
  await page.goto('/auth/confirm?token_hash=forged&type=magiclink&next=/today');
  await expect(page).toHaveURL(/\/sign-in\?reason=link$/);
  await expect(page.getByText('That sign-in link has expired or was already used.')).toBeVisible();
});

test('links never redirect off-site', async ({ page }) => {
  const member = await createMember(['operator']);
  await signInAs(page, member.email, 'https://evil.example.test/steal');
  await expect(page).toHaveURL(/\/today$/);
});

test('QA-003: a disabled membership is cut off on the next request', async ({ page }) => {
  const member = await createMember(['operator']);
  await signInAs(page, member.email);
  await expect(page.getByRole('heading', { level: 1, name: "Today's work" })).toBeVisible();

  const { error } = await admin()
    .from('memberships')
    .update({ status: 'disabled', disabled_at: new Date().toISOString() })
    .eq('id', member.membershipId);
  expect(error).toBeNull();

  await page.goto('/tasks');
  await expect(page).toHaveURL(/\/sign-in\?reason=disabled$/);
  await expect(page.getByText('Your access has been turned off.', { exact: false })).toBeVisible();
  // Signed out for good: going back doesn't restore access.
  await page.goto('/today');
  await expect(page).toHaveURL(/\/sign-in/);
});

test('QA-003: a deactivated account is cut off even with an active membership', async ({
  page,
}) => {
  const member = await createMember(['operator']);
  await signInAs(page, member.email);
  await expect(page).toHaveURL(/\/today$/);
  await admin().from('profiles').update({ is_active: false }).eq('id', member.userId);
  await page.goto('/samples');
  await expect(page).toHaveURL(/\/sign-in\?reason=disabled$/);
});

test('sign out ends the session', async ({ page }) => {
  const member = await createMember(['operator']);
  await signInAs(page, member.email, '/account');
  await expect(page.getByText(member.email)).toBeVisible();
  await expect(page.getByText(member.organizationCode, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/today');
  await expect(page).toHaveURL(/\/sign-in/);
});
