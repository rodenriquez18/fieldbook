import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { memberOf } from './support/program';

/**
 * Materials (decision 0006): an operator records a supplier delivery that arrived late and a
 * damaged Tenkara kit as non-conforming with a photo; Tenkara records the resolution; the
 * operator sees it. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test('receipts, a non-conforming kit and its resolution', async ({ browser }) => {
  const lot = `L-${randomUUID().slice(0, 6)}`;
  const owner = await createMember(['company_owner']);
  const operator = await memberOf(owner.organizationId, owner.organizationCode, ['operator']);
  const designer = await createMember(['program_designer'], 'datafield');

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, '/today');
  await page.getByRole('link', { name: 'Materials and receipts' }).click();
  const form = page.getByRole('region', { name: 'Record a receipt' });
  await form.getByLabel('From', { exact: true }).selectOption('supplier');
  await form.getByLabel('Supplier name (if from your supplier)').fill('Synthetic Chem Co');
  await form.getByLabel('Material', { exact: true }).fill('Zelan R3');
  await form.getByLabel('Lot number').fill(lot);
  await form.getByLabel('Quantity').fill('25');
  await form.getByLabel('Unit', { exact: true }).fill('kg');
  await form.getByLabel('Expected on').fill('2026-11-28');
  await form.getByLabel('Received on').fill('2026-12-01');
  await form.getByRole('button', { name: 'Save receipt' }).click();
  const receipts = page.getByRole('region', { name: 'Receipts' });
  const good = receipts.getByRole('listitem').filter({ hasText: lot });
  await expect(good).toContainText('25 kg');
  await expect(good).toContainText('3 days late');
  await expect(good.getByText('Conforming', { exact: true })).toBeVisible();

  await form.getByLabel('From', { exact: true }).selectOption('tenkara');
  await form.getByLabel('Material', { exact: true }).fill('Test kit');
  await form.getByLabel('Lot number').fill(`${lot}-K`);
  await form.getByLabel('Quantity').fill('2');
  await form.getByLabel('Unit', { exact: true }).fill('kit');
  await form.getByLabel('Received on').fill('2026-12-02');
  await form.getByLabel('Condition').selectOption('non_conforming');
  await form.getByRole('button', { name: 'Save receipt' }).click();
  await expect(form.getByRole('alert')).toContainText('Say what is wrong');
  await form.getByLabel('What is wrong (if non-conforming)').fill('Two vials cracked in transit');
  await form.getByRole('button', { name: 'Save receipt' }).click();
  const bad = receipts.getByRole('listitem').filter({ hasText: `${lot}-K` });
  await expect(bad.getByText('Non-conforming', { exact: true })).toBeVisible();
  const attach = bad.getByRole('form', {
    name: new RegExp(`Attach a file to Test kit lot ${lot}-K`),
  });
  await attach.getByLabel('Attach', { exact: true }).selectOption('photo');
  await attach
    .getByLabel('File', { exact: true })
    .setInputFiles({ name: 'cracked.png', mimeType: 'image/png', buffer: png });
  await attach.getByRole('button', { name: 'Attach' }).click();
  await expect(bad.getByRole('link', { name: 'Photo: cracked.png' })).toBeVisible();

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/materials?org=${owner.organizationId}`);
  const desBad = des.getByRole('listitem').filter({ hasText: `${lot}-K` });
  await desBad.getByLabel('How it was resolved').fill('Replacement kit shipped on 2026-12-03');
  await desBad.getByRole('button', { name: 'Record resolution' }).click();
  await expect(desBad).toContainText('Non-conforming, resolved');
  await expect(des.getByRole('region', { name: 'Record a receipt' })).toHaveCount(0);

  await page.reload();
  await expect(bad).toContainText('Tenkara: Replacement kit shipped on 2026-12-03');
});
