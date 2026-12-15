import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Supply requests, outbound shipments and the monthly log (decision 0006): the operator asks
 * Tenkara for a kit; Tenkara ships it; the operator records the receipt and marks the request
 * delivered; the operator ships a sample to Tenkara, Tenkara marks it received; the month's log
 * lists both and downloads as CSV. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('a supply request, a sample shipment and the monthly log', async ({ browser }) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const designer = await createMember(['program_designer'], 'datafield');
  const ownerApi = await apiAs(owner.email);
  const ag = await admin()
    .from('agreements')
    .select('terms_sha256')
    .eq('id', program.agreementId)
    .single();
  await ownerApi.rpc('accept_agreement', {
    p_agreement: program.agreementId,
    p_full_name: 'Synthetic Owner',
    p_job_title: 'Company owner',
    p_terms_sha256: ag.data?.terms_sha256 ?? '',
    p_ip: '127.0.0.1',
    p_user_agent: 'e2e',
  });
  expect((await ownerApi.rpc('commit_run', { p_run: program.runId })).error).toBeNull();

  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  const sampleCode = `FB-${program.code}-R001-S01`;
  await expect(op.getByText(sampleCode)).toBeVisible();

  // Supply request → shipped by Tenkara → received → delivered.
  await op.goto('/materials');
  const supplies = op.getByRole('region', { name: 'Supply requests to Tenkara' });
  await supplies.getByLabel('What you need').fill('Test kit');
  await supplies.getByLabel('Quantity').fill('2');
  await supplies.getByLabel('Unit').fill('kit');
  await supplies.getByRole('button', { name: 'Request supplies' }).click();
  const request = supplies.getByRole('listitem').filter({ hasText: 'Test kit' });
  await expect(request.getByText('Requested')).toBeVisible();

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/materials?org=${program.orgId}`);
  const desRequest = des
    .getByRole('region', { name: 'Supply requests to Tenkara' })
    .getByRole('listitem')
    .filter({ hasText: 'Test kit' });
  await desRequest.getByLabel('Decision').selectOption('shipped');
  await desRequest.getByLabel('Carrier').fill('DHL');
  await desRequest.getByLabel('Tracking number').fill('JD0001');
  await desRequest.getByRole('button', { name: 'Answer' }).click();
  await expect(desRequest.getByText('Shipped', { exact: true })).toBeVisible();

  await op.reload();
  const form = op.getByRole('region', { name: 'Record a receipt' });
  await form.getByLabel('From', { exact: true }).selectOption('tenkara');
  await form.getByLabel('Material', { exact: true }).fill('Test kit');
  await form.getByLabel('Lot number').fill('K-77');
  await form.getByLabel('Quantity').fill('2');
  await form.getByLabel('Unit', { exact: true }).fill('kit');
  await form.getByLabel('Received on').fill(new Date().toISOString().slice(0, 10));
  await form.getByRole('button', { name: 'Save receipt' }).click();
  await expect(op.getByRole('region', { name: 'Receipts' })).toContainText('K-77');
  await request.getByLabel('Receipt of what arrived').selectOption({ index: 1 });
  await request.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(request.getByText('Delivered')).toBeVisible();

  // Outbound sample shipment → received by Tenkara.
  const shipments = op.getByRole('region', { name: 'Outbound sample shipments' });
  await shipments.getByLabel('Destination').fill('Tenkara lab');
  await shipments.getByLabel('Carrier').fill('UPS');
  await shipments.getByLabel('Samples in the shipment').selectOption({ label: sampleCode });
  await shipments.getByRole('button', { name: 'Record shipment' }).click();
  const shipment = shipments.getByRole('listitem').filter({ hasText: 'Tenkara lab' });
  await expect(shipment).toContainText(sampleCode);
  await expect(shipment.getByText('In transit')).toBeVisible();
  await des.reload();
  const desShipment = des
    .getByRole('region', { name: 'Outbound sample shipments' })
    .getByRole('listitem')
    .filter({ hasText: 'Tenkara lab' });
  await desShipment.getByRole('button', { name: 'Mark received' }).click();
  await expect(desShipment.getByText(/^Received/)).toBeVisible();

  // The month's log lists the receipt and the shipment, and downloads as CSV.
  await op.reload();
  const log = op.getByRole('table', { name: /Shipping and receiving log/ });
  await expect(log).toContainText('K-77');
  await expect(log).toContainText(sampleCode);
  const href = (await op.getByRole('link', { name: 'Download CSV' }).getAttribute('href')) ?? '';
  const csv = await (await op.request.get(href)).text();
  expect(csv.split('\n')[0]).toBe(
    'direction,date,what,lot_or_samples,quantity,from_or_to,carrier,tracking,condition',
  );
  expect(csv).toContain(sampleCode);
});
