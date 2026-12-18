import { expect, test } from '@playwright/test';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Steps without a connection (ADR 0009; spec: Saved on the device vs received, QA-042): with the
 * network off, a saved step stays on the phone, shown as not sent and counted in the unsent-work
 * banner; back online it sends by itself, once, and the run shows it as recorded. SYNTHETIC data.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a step saved offline is kept on the phone and sent when back online', async ({ browser }) => {
  const program = await copyProgram000({
    runSteps: [{ instruction: 'Load the powders and dry mix', title: 'Dry mix', timed: true }],
  });
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const db = admin();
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

  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  const step = page.getByTestId('step-1');
  await step.getByRole('button', { name: 'Start' }).click();
  await step.getByRole('button', { name: 'Finish' }).click();

  await context.setOffline(true);
  await step.getByRole('button', { name: 'Save step 1. Dry mix' }).click();
  await expect(step.getByRole('status')).toContainText('Saved on this phone, not sent yet');
  await expect(page.getByText(/1 record is saved on this device/)).toBeVisible();
  expect(
    must(await db.from('run_step_records').select('id').eq('run_id', program.runId), 'records'),
  ).toHaveLength(0);

  await context.setOffline(false);
  await expect(step.getByRole('status')).toContainText('Done:', { timeout: 30_000 });
  await expect(page.getByText(/saved on this device/)).toHaveCount(0);
  const records = must(
    await db.from('run_step_records').select('id, device_offset_ms').eq('run_id', program.runId),
    'records',
  );
  expect(records).toHaveLength(1);
  expect(Math.abs(records[0]?.device_offset_ms ?? 99999)).toBeLessThan(5000);
});
