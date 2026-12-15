import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Production review and payment milestones (decision 0006, step 6; Rod: A, two fixed points): on a
 * milestone agreement (30 %), a data reviewer verifies production while the observations continue;
 * 30 % of the run's rate becomes payable at once, and the manufacturer sees production verified.
 * The real ledger is used, with test data only (no money moves).
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a reviewer verifies production and the production milestone becomes payable', async ({
  browser,
}) => {
  const program = await copyProgram000({ real: true, milestonePct: 30 });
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
  const opApi = await apiAs(operator.email);
  must(
    await opApi.rpc('log_production', {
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

  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, reviewer.email, `/review/${program.runId}`);
  await expect(page.getByText('verifying production now makes the production share')).toBeVisible();
  await page.getByRole('button', { name: 'Verify production' }).click();
  await expect(page.getByText('Production verified', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify production' })).toHaveCount(0);

  const ledger = must(
    await db
      .from('ledger_entries')
      .select('kind, amount_minor')
      .eq('run_id', program.runId)
      .order('kind'),
    'ledger',
  );
  expect(ledger).toEqual([
    { kind: 'earned', amount_minor: 30000 },
    { kind: 'payable', amount_minor: 30000 },
  ]);
  const run = must(
    await db.from('runs').select('quality_status').eq('id', program.runId).single(),
    'run',
  );
  expect(run.quality_status).toBe('pending_review');

  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, `/runs/${program.runId}`);
  await expect(op.getByText('Production verified by Tenkara')).toBeVisible();
});
