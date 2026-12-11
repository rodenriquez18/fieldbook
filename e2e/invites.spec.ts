import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, createMember, signInAs } from './support/auth';
import { enrolMfa, inviteEmailTo, sendInvite } from './support/invites';

// M2.1 invites (spec: invite-only access; EC-29, EC-30): sent by email, accepted once, re-sent,
// cancelled; owners invite supervisors and operators; admins invite company owners.

const newEmail = (code: string) =>
  `invitee-${randomBytes(3).toString('hex')}@${code.toLowerCase()}.example.test`;

test('a company owner invites an operator, who joins from the email', async ({ page, browser }) => {
  const owner = await createMember(['company_owner']);
  await signInAs(page, owner.email, '/people');
  await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Company owner', exact: true })).toHaveCount(0);
  await expectNoA11yViolations(page);

  const email = newEmail(owner.organizationCode);
  await sendInvite(page, email, 'Operator');
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row.getByText('Open')).toBeVisible();

  const { link } = await inviteEmailTo(email);
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(link);
  await expect(invitee).toHaveURL(/\/today$/);
  await invitee.goto('/account');
  await expect(invitee.getByText(owner.organizationName, { exact: true })).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole('listitem').filter({ hasText: email }).getByText('Accepted'),
  ).toBeVisible();
});

test('operators do not manage people', async ({ page }) => {
  const operator = await createMember(['operator']);
  await signInAs(page, operator.email);
  await expect(page.getByRole('link', { name: 'People' })).toHaveCount(0);
  const res = await page.goto('/people');
  expect(res?.status()).toBe(404);
});

test('re-sending replaces the old link; cancelling stops the invite', async ({ page, browser }) => {
  const owner = await createMember(['company_owner']);
  await signInAs(page, owner.email, '/people');

  const email = newEmail(owner.organizationCode);
  await sendInvite(page, email, 'Supervisor');
  const first = await inviteEmailTo(email);

  await page.getByRole('button', { name: 'Re-send' }).click();
  const second = await inviteEmailTo(email, first.link);
  expect(second.token).not.toBe(first.token);

  // The first token no longer works, even for the right person.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(second.link.replace(second.token, first.token));
  await expect(invitee).toHaveURL(/\/invite\/problem\?reason=invite_not_found$/);
  await expectNoA11yViolations(invitee);

  await page.getByRole('button', { name: 'Cancel invite' }).click();
  await expect(page.getByText('Cancelled')).toBeVisible();
  await invitee.goto(`/invite/accept?token=${second.token}`);
  await expect(invitee).toHaveURL(/\/invite\/problem\?reason=invite_revoked$/);
});

test('EC-29: a forwarded invite token does not work for another account', async ({
  page,
  browser,
}) => {
  const owner = await createMember(['company_owner']);
  await signInAs(page, owner.email, '/people');
  const email = newEmail(owner.organizationCode);
  await sendInvite(page, email, 'Operator');
  const { token } = await inviteEmailTo(email);

  const stranger = await createMember(['operator']);
  const other = await (await browser.newContext()).newPage();
  await signInAs(other, stranger.email);
  await other.goto(`/invite/accept?token=${token}`);
  await expect(other).toHaveURL(/\/invite\/problem\?reason=invite_wrong_account$/);
  await expect(other.getByText('sent to a different email address')).toBeVisible();
});

test('a Datafield admin (with MFA) creates a manufacturer and invites its owner', async ({
  page,
  browser,
}) => {
  const df = await createMember(['admin'], 'datafield');
  await signInAs(page, df.email);
  await enrolMfa(page);
  await page.goto('/people');

  const code = `MFR-${randomBytes(2).toString('hex').toUpperCase()}`;
  await page.getByLabel('Company name').fill(`Synthetic ${code}`);
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Create manufacturer' }).click();
  await expect(page.getByText('Created.')).toBeVisible();
  await page.getByRole('link', { name: code }).click();
  await expect(
    page.getByRole('heading', { name: new RegExp(`Members of Synthetic ${code}`) }),
  ).toBeVisible();

  const email = newEmail(code);
  await sendInvite(page, email, 'Company owner');
  const { link } = await inviteEmailTo(email);
  const ownerPage = await (await browser.newContext()).newPage();
  await ownerPage.goto(link);
  await expect(ownerPage).toHaveURL(/\/today$/);
  await expect(ownerPage.getByRole('link', { name: 'People' }).first()).toBeVisible();

  const { data } = await admin().from('organizations').select('id').eq('code', code).single();
  expect(data?.id).toBeTruthy();
});

// Regression (demo, Dec 11): an admin's Cancel on /people?org=… worked in the database but the
// page gave no sign of it. The row must turn "Cancelled" without a manual reload.
test('a Datafield admin cancels an invite and sees it cancelled', async ({ page }) => {
  const mfr = await createMember(['operator']);
  const df = await createMember(['admin'], 'datafield');
  await signInAs(page, df.email);
  await enrolMfa(page);
  await page.goto(`/people?org=${mfr.organizationId}`);

  const email = newEmail(mfr.organizationCode);
  await sendInvite(page, email, 'Company owner');
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row.getByText('Open')).toBeVisible();

  await row.getByRole('button', { name: 'Cancel invite' }).click();
  await expect(row.getByText('Cancelled')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Cancel invite' })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`org=${mfr.organizationId}`));
});

test('cancelling an invite that was already accepted says it did not work', async ({
  page,
  browser,
}) => {
  const owner = await createMember(['company_owner']);
  await signInAs(page, owner.email, '/people');
  const email = newEmail(owner.organizationCode);
  await sendInvite(page, email, 'Operator');
  const { link } = await inviteEmailTo(email);

  // Accepted in another browser while this page still shows "Open".
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(link);
  await expect(invitee).toHaveURL(/\/today$/);

  const row = page.getByRole('listitem').filter({ hasText: email });
  await row.getByRole('button', { name: 'Cancel invite' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'That did not work' })).toBeVisible();
  await page.reload();
  await expect(row.getByText('Accepted')).toBeVisible();
});
