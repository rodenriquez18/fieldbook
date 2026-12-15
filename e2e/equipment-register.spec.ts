import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';

/**
 * Equipment register (decision 0006): a designer adds a model to the approved list; the company
 * owner links a machine to it, records a processing limit and logs maintenance; once Tenkara marks
 * the machine Tenkara-owned, only Tenkara logs its maintenance. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('approved list, ownership, limits and maintenance', async ({ browser }) => {
  const tag = randomUUID().slice(0, 6);
  const designer = await createMember(['program_designer'], 'datafield');
  const owner = await createMember(['company_owner']);

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, '/account');
  await des.getByRole('link', { name: 'Approved equipment list' }).click();
  await des.getByLabel('Equipment', { exact: true }).fill(`Disperser ${tag}`);
  await des.getByLabel('Model').fill('HSD-5');
  await des.getByRole('button', { name: 'Add to the list' }).click();
  await expect(des.getByText(`Disperser ${tag}`)).toBeVisible();

  const own = await (await browser.newContext()).newPage();
  await signInAs(own, owner.email, '/company');
  const equipment = own.getByRole('region', { name: 'Equipment register' });
  await equipment.getByLabel('Name', { exact: true }).fill('Mixer A');
  await equipment.getByRole('button', { name: 'Add equipment' }).click();
  await equipment
    .getByRole('link', { name: 'Register, limits and maintenance for Mixer A' })
    .click();
  await expect(own.getByRole('heading', { name: 'Mixer A', level: 1 })).toBeVisible();
  const machineUrl = own.url();

  const register = own.getByRole('region', { name: 'Register' });
  await expect(register.getByText('Partner-owned')).toBeVisible();
  await expect(register.getByLabel('Owner')).toHaveCount(0);
  await register
    .getByLabel('Matches Tenkara-approved model')
    .selectOption({ label: `Disperser ${tag} · HSD-5` });
  await register.getByRole('button', { name: 'Save register' }).click();
  await expect(register.getByText(`Approved model: Disperser ${tag} HSD-5`)).toBeVisible();

  const limits = own.getByRole('region', { name: 'Processing limits' });
  await limits.getByLabel('What the limit is about').fill('Batch size');
  await limits.getByLabel('Minimum').fill('5');
  await limits.getByLabel('Maximum').fill('50');
  await limits.getByLabel('Unit').fill('L');
  await limits.getByRole('button', { name: 'Add limit' }).click();
  await expect(limits.getByText('5 to 50 L')).toBeVisible();

  const maintenance = own.getByRole('region', { name: 'Maintenance log' });
  await maintenance.getByLabel('Done on').fill('2026-12-01');
  await maintenance.getByLabel('Type of work').selectOption('preventive');
  await maintenance.getByLabel('What was done').fill('Replaced blade and seals');
  await maintenance.getByRole('button', { name: 'Log maintenance' }).click();
  await expect(maintenance.getByText('Replaced blade and seals')).toBeVisible();

  // Tenkara marks the machine as its own: from then on, only Tenkara logs maintenance.
  await des.goto(machineUrl);
  const desRegister = des.getByRole('region', { name: 'Register' });
  await desRegister.getByLabel('Owner').selectOption('tenkara');
  await desRegister.getByRole('button', { name: 'Save register' }).click();
  await expect(desRegister.getByText(/Tenkara owns this machine/)).toBeVisible();
  await own.reload();
  await expect(
    own.getByText('Tenkara maintains this machine and logs its maintenance.'),
  ).toBeVisible();
  await expect(own.getByRole('button', { name: 'Log maintenance' })).toHaveCount(0);
});
