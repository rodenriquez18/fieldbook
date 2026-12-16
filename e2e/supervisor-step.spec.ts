import { expect, test, type Browser } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Supervisor step (Rod: option A), through the screens. A Tenkara designer turns it on; the
 * operator's production log goes to the company's supervisor, who returns it with a note; the
 * operator fixes the value (logged with a reason) and sends it back; the supervisor sends it to
 * Tenkara. Until then the data reviewer sees the run as "with the supervisor" and can't review it.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(240_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function signedIn(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  return page;
}

test('hold, return, fix, resend, send to Tenkara', async ({ browser }, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const supervisor = await memberOf(program.orgId, program.orgCode, ['supervisor']);
  const designer = await createMember(['program_designer'], 'datafield');
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const db = admin();

  // The designer turns the step on.
  const des = await signedIn(browser, designer.email, `/programs/${program.programId}`);
  const step = des.getByRole('region', { name: 'Supervisor check' });
  await expect(step.getByTestId('supervisor-state')).toHaveText(
    'Off: work goes straight to Tenkara',
  );
  await step.getByLabel("Send operators' work to their supervisor first").check();
  await step.getByRole('button', { name: 'Save supervisor setting' }).click();
  await expect(step.getByTestId('supervisor-state')).toHaveText(
    "On: operators' work goes to their supervisor first",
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
  must(
    await (
      await apiAs(operator.email)
    ).rpc('log_production', {
      p_run: program.runId,
      p_request_id: crypto.randomUUID(),
      p_produced_at: new Date().toISOString(),
      p_values: {
        cure_temperature: { value: 25 },
        humidity_exposure: { value: 90 },
        coating_thickness: { value: 100 },
        substrate: { value: 'Steel panel, 100 × 150 mm' },
      },
    }),
    'production',
  );

  // Tenkara sees it is with the supervisor and can't review it yet.
  const rev = await signedIn(browser, reviewer.email, '/review');
  await expect(
    rev
      .getByRole('link', { name: new RegExp(`${program.code} · R001`) })
      .getByText('With the supervisor', { exact: true }),
  ).toBeVisible();
  await rev.goto(`/review/${program.runId}`);
  await expect(
    rev.getByText(/1 submission on this run is still with the company's supervisor/),
  ).toBeVisible();
  await expect(rev.getByRole('heading', { name: 'Data review' })).toBeHidden();

  // The supervisor finds it in their tasks and returns it.
  const sup = await signedIn(browser, supervisor.email, '/tasks');
  await sup
    .getByRole('link', {
      name: `Check run R001 of program ${program.code} before it goes to Tenkara`,
    })
    .click();
  const check = sup.getByRole('region', { name: 'Supervisor check' });
  await expect(check.getByText('With the supervisor', { exact: true })).toBeVisible();
  await check
    .getByLabel('What should be fixed in Production log')
    .fill('Thickness was measured before curing; measure it again');
  await check.getByRole('button', { name: 'Return to the operator' }).click();
  await expect(check.getByText('Returned to the operator', { exact: true })).toBeVisible();

  // The operator sees why, fixes the value with a reason and sends it back.
  const op = await signedIn(browser, operator.email, '/tasks');
  const task = op.getByRole('link', { name: /Fix run R001: your supervisor returned it/ });
  await expect(task).toContainText('Thickness was measured before curing');
  await task.click();
  await op.getByText('Correct Coating thickness').click();
  await op.getByLabel('Corrected Coating thickness', { exact: true }).fill('104');
  await op
    .getByLabel('Why Coating thickness is being corrected')
    .fill('Measured again after curing');
  await op.getByRole('button', { name: 'Save correction' }).click();
  await expect(op.getByText('Measured again after curing').first()).toBeVisible();
  const opCheck = op.getByRole('region', { name: 'Supervisor check' });
  await opCheck.getByRole('button', { name: 'Send Production log back to the supervisor' }).click();
  await expect(opCheck.getByText('With the supervisor', { exact: true })).toBeVisible();

  // The supervisor sends it to Tenkara.
  await sup.reload();
  await check.getByLabel('Note for Tenkara on Production log (optional)').fill('Checked');
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(sup, testInfo, 'supervisor-check');
  await expectNoA11yViolations(sup);
  await check.getByRole('button', { name: 'Send to Tenkara' }).click();
  await expect(check.getByText('Sent to Tenkara', { exact: true })).toBeVisible();
  await expect(
    check.getByText('Everything on this run has been checked and sent to Tenkara.'),
  ).toBeVisible();

  // Now Tenkara reviews it; the supervisor's return was not a Tenkara correction.
  await rev.reload();
  await expect(rev.getByText(/still with the company's supervisor/)).toBeHidden();
  await expect(rev.getByRole('heading', { name: 'Data review' })).toBeVisible();
  const corrections = must(
    await db
      .from('reviews')
      .select('id')
      .eq('run_id', program.runId)
      .eq('decision', 'needs_correction'),
    'reviews',
  );
  expect(corrections).toHaveLength(0);
});
