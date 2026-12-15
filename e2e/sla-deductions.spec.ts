import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { enrolMfa } from './support/invites';
import { copyProgram000, memberOf } from './support/program';

/**
 * SLA breaches and suggested deductions (decision 0006 step 6c): the agreement carries a rate per
 * correction request and a cap; a run sent back for correction shows as a breach with the suggested
 * amount; a payment approver decides a deduction with a reason; the company owner sees it.
 * The real ledger is used with test data only (no money moves).
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a breach is suggested, the approver decides, the owner sees why', async ({ browser }) => {
  const program = await copyProgram000({ real: true, milestonePct: 30 });
  const db = admin();
  must(
    await db
      .from('agreements')
      .update({ sla_correction_pct: 3, sla_cap_pct: 20 })
      .eq('id', program.agreementId)
      .select('id'),
    'sla terms',
  );
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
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
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const revApi = await apiAs(reviewer.email);
  const rev = () =>
    db
      .from('runs')
      .select('revision')
      .eq('id', program.runId)
      .single()
      .then((r) => r.data?.revision ?? 0);
  must(
    await revApi.rpc('review_production', { p_run: program.runId, p_revision: await rev() }),
    'production review',
  );
  must(
    await revApi.rpc('review_run', {
      p_run: program.runId,
      p_revision: await rev(),
      p_decision: 'needs_correction',
      p_outcome: null,
      p_note: 'Thickness photo missing',
    }),
    'correction',
  );

  const approver = await createMember(['payment_approver'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, approver.email, '/account');
  await enrolMfa(page);
  await page.goto(`/payments/${program.assignmentId}`);
  const sla = page.getByRole('region', { name: 'Service levels and deductions' });
  await expect(sla.getByText('Sent back for correction once')).toBeVisible();
  await expect(sla.getByText('suggested deduction still open: USD 30.00')).toBeVisible();
  await sla.getByLabel('Amount to deduct').fill('20');
  await sla.getByLabel('Reason (the manufacturer sees it)').fill('One correction; agreed 20.00');
  await sla.getByRole('button', { name: 'Record deduction' }).click();
  await expect(sla.getByText('One correction; agreed 20.00')).toBeVisible();
  await expect(sla.getByText('suggested deduction still open: USD 10.00')).toBeVisible();

  const o = await (await browser.newContext()).newPage();
  await signInAs(o, owner.email, '/company/payments');
  await expect(o.getByText('One correction; agreed 20.00')).toBeVisible();
  await expect(o.getByRole('button', { name: 'Record deduction' })).toHaveCount(0);
});
