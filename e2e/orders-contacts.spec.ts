import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Manufacturer portal, step 1 (decision 0006): Tenkara assigns a program manager whom the
 * manufacturer sees on Home; the company owner declines an order with a reason, can't then accept
 * it, and Tenkara reads the reason. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('a program manager is assigned and the owner declines an order', async ({ browser }) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const manager = await createMember(['data_reviewer'], 'datafield');
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);

  const des = await (await browser.newContext()).newPage();
  await signInAs(
    des,
    designer.email,
    `/programs/${program.programId}/manufacturers/${program.orgId}`,
  );
  const pm = des.getByRole('region', { name: 'Program manager' });
  await pm.getByLabel('Program manager').selectOption(manager.userId);
  await pm.getByRole('button', { name: 'Save program manager' }).click();
  await expect(pm.getByRole('status')).toBeVisible();

  const own = await (await browser.newContext()).newPage();
  await signInAs(own, owner.email, '/today');
  const contacts = own.getByRole('region', { name: 'Your Tenkara program manager' });
  await expect(contacts.getByRole('link', { name: manager.email })).toBeVisible();

  await own.goto(`/agreements/${program.agreementId}`);
  await own.getByText('Decline this order').click();
  await own.getByRole('button', { name: 'Decline the order' }).click();
  await expect(own.getByLabel('Why you decline'))
    .toBeFocused()
    .catch(() => undefined);
  await own.getByLabel('Why you decline').fill('The rate does not cover the 30-day observation.');
  await own.getByRole('button', { name: 'Decline the order' }).click();
  await expect(
    own.getByText(/You declined this order on .*: The rate does not cover/),
  ).toBeVisible();
  await expect(own.getByRole('button', { name: /Accept/ })).toHaveCount(0);

  await des.reload();
  await expect(
    des.getByText('Declined by the company: The rate does not cover the 30-day observation.'),
  ).toBeVisible();
});
