import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';

/**
 * Tenkara SOPs (decision 0006): a designer publishes an SOP; an operator sees it to read on Home,
 * opens it and acknowledges it; a new version asks again. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

const pdf = (name: string) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n% synthetic ${name}\n%%EOF\n`),
});

test('an SOP is published, read and acknowledged, and a new version asks again', async ({
  browser,
}) => {
  const code = `SOP-${randomUUID().slice(0, 6).toUpperCase()}`;
  const designer = await createMember(['program_designer'], 'datafield');
  const operator = await createMember(['operator']);

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, '/sops');
  const publish = async (title: string) => {
    const form = des.getByRole('form', { name: 'Publish an SOP' });
    await form.getByLabel('Code (same code for a new version)').fill(code);
    await form.getByLabel('Title').fill(title);
    await form.getByLabel('In effect from').fill('2026-12-15');
    await form.getByLabel('PDF (up to 50 MB)').setInputFiles(pdf(`${title}.pdf`));
    await form.getByRole('button', { name: 'Publish' }).click();
    await expect(des.getByRole('link', { name: title, exact: true })).toBeVisible();
  };
  await publish(`Labelling ${code}`);

  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, '/today');
  await op.getByRole('link', { name: /Tenkara SOPs? to read/ }).click();
  const item = op.getByRole('listitem').filter({ hasText: code });
  await expect(item).toContainText(`${code} v1`);
  await expect(item.getByText('To read')).toBeVisible();
  const file = await op.request.get(
    (await item.getByRole('link', { name: `Labelling ${code}` }).getAttribute('href')) ?? '',
  );
  expect(file.status()).toBe(200);
  await item.getByRole('button', { name: 'I have read this SOP' }).click();
  await expect(item.getByText('Acknowledged')).toBeVisible();

  await publish(`Labelling ${code} (revised)`);
  await expect(des.getByRole('listitem').filter({ hasText: code })).toContainText(
    'No acknowledgements',
  );
  await op.reload();
  await expect(item).toContainText(`${code} v2`);
  await expect(item.getByText('To read')).toBeVisible();
});
