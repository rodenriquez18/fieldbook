import { expect, test } from '@playwright/test';
import { admin, createMember, signInAs } from './support/auth';
import { enrolMfa } from './support/invites';

/**
 * Demo-only role viewer (Rod, Dec 15): a Tenkara admin switches this browser into the synthetic
 * demo account of a role and sees exactly that role's app; from there they can switch to another
 * role. Other people are never offered it. Every switch is recorded. Local runs use APP_ENV=local.
 * The demo accounts are shared, so this runs on one project only.
 */
test.skip(() => test.info().project.name !== 'desktop-chromium', 'Shared demo accounts');
test.setTimeout(120_000);

test('an admin views the app as the operator, then as the designer', async ({ browser }) => {
  const adminUser = await createMember(['admin'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, adminUser.email, '/account');
  await enrolMfa(page);
  await page.goto('/account');
  const switcher = page.getByRole('region', { name: 'View the app as another role (demo only)' });
  await switcher.getByLabel('Role').selectOption('operator');
  await switcher.getByRole('button', { name: 'View as this role' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(
    page.getByText('Demo view: you are signed in as the Operator demo account.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tasks' }).first()).toBeVisible();

  await page.getByRole('link', { name: 'Switch role' }).click();
  await switcher.getByLabel('Role').selectOption('program_designer');
  await switcher.getByRole('button', { name: 'View as this role' }).click();
  await expect(
    page.getByText('Demo view: you are signed in as the Program designer demo account.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Programs' }).first()).toBeVisible();

  // Back to my own account in one click: no email, no second two-step sign-in (Rod, Dec 16).
  const context = page.context();
  const saved = (await context.cookies()).find((c) => c.name === 'fieldbook-view-as-return');
  expect(saved?.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Back to my account' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(adminUser.email)).toBeVisible();
  await expect(page.getByText(/Demo view: you are signed in as/)).toHaveCount(0);
  await page.goto('/jobs');
  await expect(page).toHaveURL(/\/jobs$/);
  expect((await context.cookies()).some((c) => c.name === 'fieldbook-view-as-return')).toBe(false);

  const events = await admin()
    .from('view_as_events')
    .select('role, actor_id')
    .eq('actor_id', adminUser.userId);
  expect(events.data).toEqual([{ role: 'operator', actor_id: adminUser.userId }]);

  // Someone who is neither an admin nor in a demo view is never offered it.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const other = await (await browser.newContext()).newPage();
  await signInAs(other, reviewer.email, '/account');
  await expect(other.getByRole('heading', { name: 'Account' }).first()).toBeVisible();
  await expect(
    other.getByRole('region', { name: 'View the app as another role (demo only)' }),
  ).toHaveCount(0);
});

test('without a kept session, coming back asks for a normal sign-in', async ({ browser }) => {
  const adminUser = await createMember(['admin'], 'datafield');
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, adminUser.email, '/account');
  await enrolMfa(page);
  await page.goto('/account');
  const switcher = page.getByRole('region', { name: 'View the app as another role (demo only)' });
  await switcher.getByLabel('Role').selectOption('data_reviewer');
  await switcher.getByRole('button', { name: 'View as this role' }).click();
  await expect(
    page.getByText('Demo view: you are signed in as the Data reviewer demo account.'),
  ).toBeVisible();
  // The kept session is gone (cleared, expired or from another browser): no way back but sign-in.
  await context.clearCookies({ name: 'fieldbook-view-as-return' });
  await page.getByRole('button', { name: 'Back to my account' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/sign-in/);
});
