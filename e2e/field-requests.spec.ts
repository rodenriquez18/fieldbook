import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * "Request a field" (spec Experiment designer, "Who designs"): a manufacturer proposes a field
 * from its company page; a Datafield designer answers it on the program's design page and the
 * manufacturer reads the answer. Another company never sees the request. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('a manufacturer requests a field and a designer declines it with a reason', async ({
  browser,
}) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const designer = await createMember(['program_designer'], 'datafield');
  const stranger = await createMember(['company_owner']);

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, owner.email, '/company');
  const section = page.getByRole('region', { name: 'Request a field' });
  await section.getByLabel('Program').selectOption(program.programId);
  await section.getByLabel("Field you'd like to record").fill('Ambient humidity at application');
  await section
    .getByLabel('Why it matters')
    .fill('Our line logs it every hour and it may explain blistering.');
  await section.getByRole('button', { name: 'Send the request' }).click();
  const item = section.getByRole('listitem').filter({ hasText: 'Ambient humidity at application' });
  await expect(item.getByText('Waiting for Datafield')).toBeVisible();

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}/design`);
  const requests = des.getByRole('region', { name: 'Field requests from manufacturers' });
  const request = requests
    .getByRole('listitem')
    .filter({ hasText: 'Ambient humidity at application' });
  await expect(request.getByText(program.orgCode)).toBeVisible();
  await request.getByLabel('Decision').selectOption('decline');
  await request.getByRole('button', { name: 'Answer' }).click();
  await expect(request.getByRole('alert')).toContainText('Say why');
  await request
    .getByLabel('Answer for the manufacturer (needed to decline)')
    .fill('Humidity is already controlled by the chamber in this protocol.');
  await request.getByRole('button', { name: 'Answer' }).click();
  // Exact: the earlier refusal message ("…the field is declined.") must not satisfy this.
  await expect(request.getByText('Declined', { exact: true })).toBeVisible();

  await page.reload();
  await expect(
    item.getByText('Humidity is already controlled by the chamber in this protocol.'),
  ).toBeVisible();
  await expect(item.getByText('Declined', { exact: true })).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signInAs(other, stranger.email, '/company');
  await expect(other.getByRole('heading', { name: 'Request a field' })).toBeVisible();
  await expect(other.getByText('Ambient humidity at application')).toHaveCount(0);
});
