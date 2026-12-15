import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000 } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Guideline files (spec: Guidelines): a designer adds a PDF attachment and a good-example photo to
 * a draft version; both show with the guidelines, open through the signed link, and a draft file
 * can be removed. Locking, visibility to operators and copying are covered by pgTAP 290.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

const pdf = Buffer.from('%PDF-1.4\n% synthetic procedure for an e2e test\n%%EOF\n');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test('a designer adds a PDF attachment and an example photo to the guidelines', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, designer.email, `/programs/${program.programId}/design`);
  await page.getByRole('button', { name: 'Start version 2' }).click();
  const up = page.getByRole('form', { name: 'Attachments and example photos' });
  await expect(up.getByLabel('Caption')).toBeVisible();

  await up.getByLabel('Caption').fill('Full coating procedure');
  await up.getByLabel('PDF file (up to 20 MB)').setInputFiles({
    name: 'procedure.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await up.getByRole('button', { name: 'Add file' }).click();
  const link = page.getByRole('link', { name: 'Full coating procedure' });
  await expect(link).toBeVisible();
  const download = await page.request.get((await link.getAttribute('href')) ?? '');
  expect(download.status()).toBe(200);
  expect((await download.body()).subarray(0, 8).toString()).toBe('%PDF-1.4');

  await up.getByLabel('Type').selectOption('good_example');
  await up.getByLabel('Caption').fill('Sharp, label readable');
  await up.getByLabel('Photo (JPEG or PNG, up to 20 MB)').setInputFiles({
    name: 'good.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await up.getByRole('button', { name: 'Add file' }).click();
  const photo = page.getByRole('img', { name: 'Sharp, label readable' });
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(1);
  await photo.scrollIntoViewIfNeeded();
  await captureReviewScreenshots(page, testInfo, 'guideline-files');

  // A PDF can't be added as an example photo.
  await up.getByLabel('Photo (JPEG or PNG, up to 20 MB)').setInputFiles({
    name: 'wrong.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await up.getByRole('button', { name: 'Add file' }).click();
  await expect(up.getByRole('alert')).toContainText('Attachments are PDFs');

  const row = page.getByRole('listitem').filter({ hasText: 'PDF attachment' });
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('link', { name: 'Full coating procedure' })).toHaveCount(0);
});
