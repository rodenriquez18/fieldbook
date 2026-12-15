import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';
import { totp } from './support/totp';

/**
 * M11 payments, through the screens. The program is a real-type copy of Program 000 filled with
 * test data (real programs are the only ones with payments; QA-053). No money moves: Fieldbook
 * records a payment made outside it.
 * - QA-030: the operator sees no rate or payments.
 * - QA-069: approval waits for the invoice; the owner uploads it.
 * - QA-016: a double click approves one payment; with no threshold set, a second approver is needed.
 * - QA-066: finance releases only with proof of transfer and the bank reference.
 * - QA-067: the owner is told and confirms receipt.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function signedIn(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  return page;
}

/** Payment approvers and finance must set up two-step sign-in before anything else. */
async function withTwoStep(browser: Browser, email: string, path: string): Promise<Page> {
  const page = await signedIn(browser, email, path);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto(path);
  return page;
}

const PDF = Buffer.from(
  '%PDF-1.4\n% e2e test document\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n',
);

test('invoice, approval with a second approver, release with proof, confirmation', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({ real: true, invoiceRequired: true });
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const expert = await createMember(['expert_reviewer'], 'datafield');
  const approver = await createMember(['payment_approver'], 'datafield');
  const approver2 = await createMember(['payment_approver'], 'datafield');
  const finance = await createMember(['finance'], 'datafield');
  const db = admin();
  await db.from('expert_profiles').insert({
    user_id: expert.userId,
    qualifications: 'Synthetic expert for e2e tests',
    synthetic: true,
  });
  const assignment = must(
    await db.from('assignments').select('id').eq('program_id', program.programId).single(),
    'assignment',
  );

  const ownerApi = await apiAs(owner.email);
  const ag = must(
    await db.from('agreements').select('terms_sha256').eq('id', program.agreementId).single(),
    'agreement',
  );
  must(
    await ownerApi.rpc('accept_agreement', {
      p_agreement: program.agreementId,
      p_full_name: 'Synthetic Owner',
      p_job_title: 'Company owner',
      p_terms_sha256: ag.terms_sha256 ?? '',
      p_ip: '127.0.0.1',
      p_user_agent: 'e2e',
    }),
    'accept',
  );
  must(await ownerApi.rpc('commit_run', { p_run: program.runId }), 'commit');
  const op = await signedIn(browser, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  await expect(op.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();

  // Data review and expert verification (M3, M10): the run is verified and its rate is payable.
  const revision = async () =>
    must(await db.from('runs').select('revision').eq('id', program.runId).single(), 'run').revision;
  for (const [person, fn] of [
    [reviewer, 'review_run'],
    [expert, 'expert_verify_run'],
  ] as const) {
    const api = await apiAs(person.email);
    const r = await api.rpc(fn, {
      p_run: program.runId,
      p_revision: await revision(),
      p_decision: 'verified',
      p_outcome: 'failed',
      p_note: '',
    });
    expect(r.error, fn).toBeNull();
  }

  // QA-030: the operator sees neither the rate nor any payment.
  await op.reload();
  await expect(op.getByText('1,000.00')).toHaveCount(0);
  await op.goto('/company/payments');
  await expect(
    op.getByText(
      'Only the company owner sees payments and earnings, unless the owner shares them with members.',
    ),
  ).toBeVisible();
  await op.goto('/today');
  await expect(op.getByRole('region', { name: 'Earnings' })).toHaveCount(0);

  // QA-069: the approver can't approve before the invoice arrives.
  const appr = await withTwoStep(browser, approver.email, `/payments/${assignment.id}`);
  await expect(appr.getByText('Required: waiting for the manufacturer')).toBeVisible();
  await appr.getByRole('button', { name: 'Approve payment' }).click();
  await expect(appr.getByRole('alert').filter({ hasText: 'requires an invoice' })).toBeVisible();

  // Home shows the owner's earnings (spec: Home screen).
  const own = await signedIn(browser, owner.email, '/today');
  await expect(own.getByRole('region', { name: 'Earnings' })).toContainText('USD 1,000.00');
  await own.goto('/company/payments');
  const section = own.getByRole('region', { name: `Program ${program.code}` });
  await expect(section.getByText('USD 1,000.00').first()).toBeVisible();
  await section.getByLabel('Invoice (PDF, JPEG or PNG)').setInputFiles({
    name: 'invoice-001.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await section.getByRole('button', { name: 'Upload invoice' }).click();
  await expect(section.getByText('Invoice uploaded.')).toBeVisible({ timeout: 15_000 });

  // QA-016: a double click approves one payment; it waits for a second approver.
  await appr.reload();
  await expect(appr.getByText('Received', { exact: true })).toBeVisible();
  await appr.getByRole('button', { name: 'Approve payment' }).dblclick();
  const payments = appr.getByRole('region', { name: 'Payments' }).last();
  await expect(payments.getByText('Waiting for a second approver')).toBeVisible({
    timeout: 15_000,
  });
  const rows = must(
    await db.from('payments').select('id, amount_minor, status').eq('assignment_id', assignment.id),
    'payments',
  );
  expect(rows).toEqual([
    expect.objectContaining({ amount_minor: 100000, status: 'awaiting_second_approval' }),
  ]);

  const appr2 = await withTwoStep(browser, approver2.email, `/payments/${assignment.id}`);
  await appr2.getByRole('button', { name: 'Give the second approval' }).click();
  await expect(appr2.getByText('Approved: waiting for finance')).toBeVisible({ timeout: 15_000 });

  // QA-066: finance releases only with proof and reference.
  const fin = await withTwoStep(browser, finance.email, `/payments/${assignment.id}`);
  await fin.getByRole('button', { name: 'Mark as released' }).click();
  await expect(fin.getByText('Upload the proof of transfer.')).toBeVisible();
  await fin.getByLabel('Proof of transfer (PDF, JPEG or PNG)').setInputFiles({
    name: 'transfer-confirmation.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await fin.getByRole('button', { name: 'Mark as released' }).click();
  await expect(fin.getByText('Enter the bank reference.')).toBeVisible();
  await fin.getByLabel('Bank reference').fill(`E2E-${program.code}-0001`);
  await fin.getByRole('button', { name: 'Mark as released' }).click();
  // The form gives way to the Released status once the page refreshes.
  await expect(
    fin.getByRole('region', { name: 'Payments' }).last().getByText('Released', { exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoA11yViolations(fin);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(fin, testInfo, 'm11-assignment-payments');

  // QA-067: the owner is told and confirms receipt.
  await own.reload();
  await expect(
    own.getByText('A payment of USD 1,000.00 has been released. Confirm when it arrives.'),
  ).toBeVisible();
  await section.getByLabel('Amount received (USD)').fill('1000');
  await section.getByRole('button', { name: 'Confirm receipt' }).click();
  await expect(section.getByText('Confirmed')).toBeVisible({ timeout: 15_000 });
  await expectNoA11yViolations(own);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(own, testInfo, 'm11-company-payments');
  const finalRow = must(
    await db
      .from('payments')
      .select('status, confirmed_amount_minor, bank_reference')
      .eq('assignment_id', assignment.id)
      .single(),
    'payment',
  );
  expect(finalRow).toEqual({
    status: 'confirmed',
    confirmed_amount_minor: 100000,
    bank_reference: `E2E-${program.code}-0001`,
  });
  expect(
    (
      await db
        .from('jobs')
        .select('id')
        .eq('type', 'notify.email')
        .eq(
          'payload->>notice_id',
          must(
            await db.from('org_notices').select('id').eq('organization_id', program.orgId).single(),
            'notice',
          ).id,
        )
    ).data?.length,
  ).toBe(1);
});
