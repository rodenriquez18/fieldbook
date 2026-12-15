import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { memberOf } from './support/program';

/**
 * Compliance hub (decision 0006): the company owner keeps a registration and a certificate on
 * file with expiry dates; one expiring soon shows on Home and in the list; a renewal replaces the
 * old one; an operator can read but not add; Tenkara staff read the company's documents.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n% synthetic ${name}\n%%EOF\n`),
});
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test('registrations and certificates with expiry tracking', async ({ browser }) => {
  const owner = await createMember(['company_owner']);
  const operator = await memberOf(owner.organizationId, owner.organizationCode, ['operator']);
  const staff = await createMember(['data_reviewer'], 'datafield');

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, owner.email, '/company');
  await page.getByRole('link', { name: 'Compliance documents' }).click();
  const add = async (title: string, expires: string, file: string) => {
    const form = page.getByRole('form', { name: 'Add a document' });
    await form.getByLabel('Title (e.g. State manufacturing registration)').fill(title);
    await form.getByLabel('Expires on').fill(expires);
    await form.getByLabel('File (PDF, JPEG or PNG, up to 50 MB)').setInputFiles(pdf(file));
    await form.getByRole('button', { name: 'Add document' }).click();
    await expect(page.getByRole('link', { name: title }).first()).toBeVisible();
  };
  await add('State registration', inDays(10), 'reg.pdf');
  const docs = page.getByRole('region', { name: 'Documents on file' });
  await expect(docs.getByRole('listitem').filter({ hasText: 'State registration' })).toContainText(
    'Expires in 10 days',
  );

  await page.goto('/today');
  await expect(
    page.getByRole('link', { name: '1 compliance document needs renewing' }),
  ).toBeVisible();

  await page.goto('/compliance');
  await add('State registration', inDays(375), 'reg-renewed.pdf');
  await expect(docs.getByRole('listitem').filter({ hasText: 'State registration' })).toContainText(
    'Valid until',
  );
  await expect(page.getByRole('region', { name: 'Replaced documents' })).toContainText(
    'State registration',
  );
  await page.goto('/today');
  await expect(page.getByRole('link', { name: /compliance document/ })).toHaveCount(0);

  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, '/compliance');
  await expect(
    op
      .getByRole('region', { name: 'Documents on file' })
      .getByRole('link', { name: 'State registration' }),
  ).toBeVisible();
  await expect(op.getByRole('form', { name: 'Add a document' })).toHaveCount(0);

  const st = await (await browser.newContext()).newPage();
  await signInAs(st, staff.email, `/compliance?org=${owner.organizationId}`);
  await expect(
    st
      .getByRole('region', { name: 'Documents on file' })
      .getByRole('link', { name: 'State registration' }),
  ).toBeVisible();
});
