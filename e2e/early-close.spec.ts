import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { enrolMfa } from './support/invites';
import { copyProgram000, memberOf } from './support/program';

/**
 * Early close (spec: Payments > Early close; Rod: B). An admin closes a manufacturer's assignment
 * early with a reason; the committed run that was never produced is closed; the manufacturer sees
 * why on its company page, on the run and in its inbox. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('an admin closes a manufacturer early and the manufacturer sees why', async ({ browser }) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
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

  const adminUser = await createMember(['admin'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, adminUser.email, '/account');
  await enrolMfa(page);
  await page.goto(`/programs/${program.programId}/manufacturers/${program.orgId}`);
  const form = page.getByRole('region', { name: 'Close early' });
  await form.getByLabel('Reason (the manufacturer sees it)').fill('Buyer withdrew the order');
  await form.getByRole('button', { name: 'Close early' }).click();
  await expect(form.getByRole('alert')).toContainText('Tick the box');
  await form.getByLabel("I understand this can't be undone.").check();
  await form.getByRole('button', { name: 'Close early' }).click();
  await expect(page.getByText(/Closed early on .*: Buyer withdrew the order/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Close early' })).toHaveCount(0);

  const run = must(
    await db.from('runs').select('closed_early_at').eq('id', program.runId).single(),
    'run',
  );
  expect(run.closed_early_at).not.toBeNull();

  const o = await (await browser.newContext()).newPage();
  await signInAs(o, owner.email, '/company');
  await expect(
    o.getByText(/Tenkara closed .* early on .*: Buyer withdrew the order/),
  ).toBeVisible();
  await o.goto(`/runs/${program.runId}`);
  await expect(o.getByText('This run was closed early with its program.')).toBeVisible();
  await expect(o.getByRole('button', { name: 'Submit production log' })).toHaveCount(0);
  await o.goto('/inbox');
  await expect(o.getByText(/Tenkara closed this program early, as of/)).toBeVisible();
});
