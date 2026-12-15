import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';

/**
 * Equipment manuals and IQ/OQ/PQ (decision 0006): the company owner adds a manual and an
 * installation qualification to a machine; the register shows which qualifications are on file
 * and the documents open through a signed link. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n% synthetic ${name} for an e2e test\n%%EOF\n`),
});

test('a machine gets its manual and IQ on file', async ({ browser }) => {
  const owner = await createMember(['company_owner']);
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, owner.email, '/company');
  const equipment = page.getByRole('region', { name: 'Equipment register' });
  await equipment.getByLabel('Name', { exact: true }).fill('Cure oven');
  await equipment.getByRole('button', { name: 'Add equipment' }).click();
  await equipment
    .getByRole('link', { name: 'Register, limits and maintenance for Cure oven' })
    .click();

  const docs = page.getByRole('region', { name: 'Manuals and qualification (IQ, OQ, PQ)' });
  await expect(docs.getByTestId('qualification-status')).toHaveText(
    /IQ missing.*OQ missing.*PQ missing/,
  );
  const form = docs.getByRole('form', { name: 'Add document' });
  await form.getByLabel('Title').fill('Operating manual');
  await form.getByLabel('File (PDF, JPEG or PNG, up to 50 MB)').setInputFiles(pdf('manual.pdf'));
  await form.getByRole('button', { name: 'Add document' }).click();
  await expect(docs.getByRole('link', { name: 'Operating manual' })).toBeVisible();

  await form.getByLabel('Document').selectOption('iq');
  await form.getByLabel('Title').fill('Installation qualification');
  await form.getByLabel('Done on').fill('2026-11-30');
  await form.getByLabel('File (PDF, JPEG or PNG, up to 50 MB)').setInputFiles(pdf('iq.pdf'));
  await form.getByRole('button', { name: 'Add document' }).click();
  await expect(docs.getByTestId('qualification-status')).toHaveText(
    /IQ on file.*OQ missing.*PQ missing/,
  );

  const href =
    (await docs.getByRole('link', { name: 'Installation qualification' }).getAttribute('href')) ??
    '';
  const file = await page.request.get(href);
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 8).toString()).toBe('%PDF-1.4');
});
