import { expect, test } from '@playwright/test';
import { admin, createMember, signInAs } from './support/auth';
import { totp } from './support/totp';

/**
 * Expert profile details (spec "Expert reviewers"): an admin records the expert's field, degree or
 * role, years of experience, conflicts of interest and the program types they may approve. The
 * database enforces program types and conflicts (pgTAP 270); this covers the admin screen.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('an admin records an expert profile with conflicts and program types', async ({ browser }) => {
  const db = admin();
  const expert = await createMember(['expert_reviewer'], 'datafield');
  const manufacturer = await createMember(['company_owner']);
  const adminUser = await createMember(['admin'], 'datafield');

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, adminUser.email, '/experts');
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto('/experts');

  const card = page.locator('section', { hasText: expert.email });
  await card.getByLabel('Qualifications').fill('Synthetic test expert: coatings chemistry');
  await card.getByLabel('Degree or role').fill('PhD, polymer chemistry');
  await card.getByLabel('Years of relevant experience').fill('12');
  await card.getByLabel('Conflicts of interest').fill('Consulted for this company (synthetic)');
  await card
    .getByLabel('Companies they must not review (codes, separated by commas)')
    .fill(manufacturer.organizationCode.toLowerCase());
  await card.getByLabel('Internal test').uncheck();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('status')).toBeVisible();

  const { data: profile } = await db
    .from('expert_profiles')
    .select('degree_or_role, years_experience, program_types, conflict_organizations')
    .eq('user_id', expert.userId)
    .single();
  expect(profile).toEqual({
    degree_or_role: 'PhD, polymer chemistry',
    years_experience: 12,
    program_types: ['real', 'synthetic'],
    conflict_organizations: [manufacturer.organizationId],
  });

  // An unknown company code is refused with a plain message.
  await card
    .getByLabel('Companies they must not review (codes, separated by commas)')
    .fill('NOPE-0');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByRole('alert')).toContainText('company code');

  await page.reload();
  await expect(
    page
      .locator('section', { hasText: expert.email })
      .getByLabel('Companies they must not review (codes, separated by commas)'),
  ).toHaveValue(manufacturer.organizationCode);
});
