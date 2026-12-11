import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { createMember, signInAs } from './support/auth';
import { enrolMfa } from './support/invites';
import { copyProgram000 } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M5 manufacturers and agreements, through the screens. A designer assigns a synthetic program to
 * a new manufacturer: the assignment starts locked (QA-032). Hard blockers offer no override
 * (QA-051); a conditional item is escalated by one designer and approved by another (QA-052).
 * The company owner keeps equipment, the device check and the safety sign-off; an admin with
 * two-step sign-in generates the agreement and the owner accepts it by clickwrap. Synthetic only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

async function as(browser: Browser, email: string, path: string, mfa = false): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, mfa ? '/today' : path);
  if (mfa) {
    await enrolMfa(page);
    await page.goto(path);
  }
  return page;
}

test('qualify a manufacturer, escalate with two people, sign the agreement', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await createMember(['company_owner']);
  const designer = await createMember(['program_designer'], 'datafield');
  const designer2 = await createMember(['program_designer'], 'datafield');
  const adminUser = await createMember(['admin'], 'datafield');
  const list = `/programs/${program.programId}/manufacturers`;
  const detail = `${list}/${owner.organizationId}`;

  // 1. A designer assigns the program; the qualification starts in progress (QA-032).
  const d1 = await as(browser, designer.email, list);
  await d1.getByLabel('Manufacturer', { exact: true }).selectOption({
    label: `${owner.organizationCode} · ${owner.organizationName}`,
  });
  await d1.getByLabel('Contract value (maximum earnings)').fill('9000');
  await d1.getByRole('button', { name: 'Assign and start qualification' }).click();
  await d1.getByRole('link', { name: new RegExp(owner.organizationCode) }).click();
  await expect(d1).toHaveURL(new RegExp(detail));
  await expect(d1.getByText('Qualification: In progress')).toBeVisible();

  // 2. Hard blockers have no override path (QA-051).
  const safety = d1.locator('li[data-requirement="safety"]');
  await expect(safety.getByText('No override possible')).toBeVisible();
  await expect(safety.getByRole('button', { name: 'Request escalation' })).toHaveCount(0);

  // 3. One designer asks to override photography; they can't approve it themselves (QA-052).
  const photo = d1.locator('li[data-requirement="photography"]');
  await photo
    .getByLabel('Reason for the override')
    .fill('Photos taken in the packing room next door');
  await photo.getByRole('button', { name: 'Request escalation' }).click();
  await expect(d1.getByText('You requested this, so someone else must approve it.')).toBeVisible();
  await expect(d1.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expectNoA11yViolations(d1);

  // 4. A second designer approves: the item is recorded as escalated.
  const d2 = await as(browser, designer2.email, detail);
  await d2.getByRole('button', { name: 'Approve' }).click();
  await expect(
    d2.locator('li[data-requirement="photography"]').getByText('Escalated'),
  ).toBeVisible();

  // 5. The owner keeps the company records: equipment, device check, safety sign-off.
  const o = await as(browser, owner.email, '/company');
  await expect(o.getByRole('heading', { level: 1, name: 'Company profile' })).toBeVisible();
  await o.getByLabel('Name', { exact: true }).fill('Thickness gauge');
  await o.getByLabel('Calibration certificate number').fill('CAL-2026-01');
  const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  await o.getByLabel('Calibration valid until').fill(nextMonth);
  await o.getByRole('button', { name: 'Add equipment' }).click();
  await expect(o.getByText(`Calibrated until ${nextMonth}`)).toBeVisible();

  await o.getByLabel('Devices in use').fill('Pixel 7');
  for (const label of [
    'Camera available on these devices',
    'Photography is allowed in the work areas',
    'Test capture worked',
    'Test upload worked',
  ])
    await o.getByLabel(label).check();
  await o.getByRole('button', { name: 'Record check' }).click();
  await expect(o.getByText(/Last check .*: passed/)).toBeVisible();

  await o.getByRole('button', { name: 'Sign off safety' }).click();
  await expect(o.getByRole('button', { name: 'Sign off safety' })).toHaveCount(0);
  await expectNoA11yViolations(o);

  // 6. An admin with two-step sign-in generates the agreement.
  const a = await as(browser, adminUser.email, detail, true);
  await a.getByLabel('Rate per run').fill('1000');
  await a.getByLabel('AI training').check();
  await a.getByRole('button', { name: 'Generate version' }).click();
  await expect(a.getByText('Waiting for acceptance')).toBeVisible();

  // 7. The owner accepts it by clickwrap.
  await o.goto('/company');
  await o.getByRole('link', { name: 'Agreement v1' }).click();
  await expect(o.getByText(/SYNTHETIC DEMO AGREEMENT/)).toBeVisible();
  await expect(
    o.getByText('Datafield entity (to be confirmed)', { exact: false }).first(),
  ).toBeVisible();
  await o.getByLabel('I have read the agreement and accept it for my company.').check();
  await o.getByLabel('Your full name').fill('Synthetic Owner');
  await o.getByLabel('Your job title').fill('Managing director');
  await o.getByRole('button', { name: 'Accept agreement' }).click();
  await expect(o.getByText(/^Accepted by Synthetic Owner, Managing director/)).toBeVisible();

  // The checklist now shows the agreement passed.
  await d1.reload();
  await expect(d1.locator('li[data-requirement="agreement"]').getByText('Passed')).toBeVisible();

  if (testInfo.project.name === 'desktop-chromium') {
    await captureReviewScreenshots(d1, testInfo, 'm5-qualification');
    await o.goto('/company');
    await captureReviewScreenshots(o, testInfo, 'm5-company');
  }
});
