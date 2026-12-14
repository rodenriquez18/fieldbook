import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M6 operator work, through the screens (synthetic Program 000 copy):
 * - QA-008: scanning another run's sample for a task is refused before anything is recorded.
 * - QA-042: with no connection, an observation is "Saved on this device", not "Received".
 * - QA-043: on a shared device, the next person can't see or send someone else's unsent work, and
 *   signing out with unsent work warns first.
 * - QA-009: a sample split into children; each keeps its own history.
 * - QA-048: a destroyed sample's later observations are Not applicable, with the reason.
 * - Incidents with a safety stop; label reprints need a supervisor.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'Chromium fake camera: Desktop and Pixel 7',
);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function typeScan(page: Page, code: string) {
  await page.getByLabel('Or type the sample ID').fill(code);
  await page.getByRole('button', { name: 'Open sample' }).click();
}

test('operator work: wrong sample, offline save, shared device, split, destroy, incident', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const operator2 = await memberOf(program.orgId, program.orgCode, ['operator']);
  const supervisor = await memberOf(program.orgId, program.orgCode, ['supervisor']);
  const db = admin();
  const s1 = `FB-${program.code}-R001-S01`;

  // Setup through the API as the real people: accept, commit, then a second run with one sample.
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
  const run1 = must(
    await db
      .from('runs')
      .select('assignment_id, protocol_version_id, design_condition_id')
      .eq('id', program.runId)
      .single(),
    'run1',
  );
  const group = must(
    await db
      .from('sample_groups')
      .select('id')
      .eq('protocol_version_id', run1.protocol_version_id)
      .limit(1)
      .single(),
    'group',
  );
  const run2 = must(
    await db
      .from('runs')
      .insert({
        program_id: program.programId,
        protocol_version_id: run1.protocol_version_id,
        design_condition_id: run1.design_condition_id,
        assignment_id: run1.assignment_id,
        run_number: 2,
      })
      .select('id')
      .single(),
    'run2',
  );
  must(
    await db
      .from('samples')
      .insert({ run_id: run2.id, sample_group_id: group.id, sample_number: 1 })
      .select('id'),
    'sample on run 2',
  );
  const s2 = `FB-${program.code}-R002-S01`;

  // Production on run 1 through the screen.
  const opContext = await browser.newContext();
  const op = await opContext.newPage();
  await signInAs(op, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  await expect(op.getByText(s1)).toBeVisible();

  // Labels: the operator prints once; a second print needs a supervisor.
  expect((await op.request.get(`/runs/${program.runId}/labels`)).status()).toBe(200);
  const again = await op.request.get(`/runs/${program.runId}/labels`);
  expect(again.status()).toBe(403);
  expect(await again.text()).toContain('ask a supervisor to reprint');

  // QA-008: the task's sample is expected; another run's sample is refused, nothing recorded.
  await op.getByRole('link', { name: s1 }).click();
  await op.getByRole('link', { name: 'Scan a label' }).first().click();
  await expect(op).toHaveURL(/\/scan\?expect=/);
  await expect(op.getByText(`This task is for sample ${s1}`)).toBeVisible();
  await typeScan(op, s2);
  await expect(op.getByRole('alert').filter({ hasText: 'wrong sample' })).toContainText(
    `wrong sample: you scanned ${s2} (run R002), but this task is for ${s1}. Nothing was recorded.`,
  );
  const s2Row = must(await db.from('samples').select('id, status').eq('code', s2).single(), 's2');
  expect(s2Row.status).toBe('awaiting_label');
  await expectNoA11yViolations(op);
  await typeScan(op, s1);
  await expect(op).toHaveURL(/\/samples\/[0-9a-f-]+\?scan=typed/);

  // QA-042: the connection to Fieldbook fails while submitting: saved on this device, not received.
  await op.route('**/samples/**', (route) =>
    route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue(),
  );
  await expect(op.getByRole('heading', { name: 'Day 0 observation' })).toBeVisible();
  await op.getByRole('group', { name: 'Blistering', exact: true }).getByLabel('No').check();
  await op.getByLabel('Blistering density').fill('0');
  await op.getByLabel('Adhesion rating').fill('5');
  await op.getByLabel('Gloss change').fill('0');
  await op.getByRole('button', { name: 'Open camera' }).click();
  await op.getByRole('button', { name: 'Take photo' }).click();
  await expect(op.getByText(/Photo quality is fine|Keep this photo anyway/)).toBeVisible();
  const reason = op.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Test camera: small synthetic frame');
  await op.getByRole('button', { name: 'Submit observation' }).click();
  await expect(op.getByText('Saved on this device').first()).toBeVisible();
  await expect(
    op.getByRole('region', { name: 'Day 0 observation' }).getByText(/^Received/),
  ).toHaveCount(0);
  await expect(
    op.getByText('1 record is saved on this device, waiting to send.', { exact: false }),
  ).toBeVisible();

  // QA-043: signing out with unsent work warns first; the work stays for this person only.
  await op.goto('/account');
  await op.getByRole('button', { name: 'Sign out' }).click();
  await expect(op.getByRole('alert').filter({ hasText: 'not been sent' })).toContainText(
    '1 record saved on this device has not been sent yet',
  );
  await op.getByRole('button', { name: 'Sign out anyway' }).click();
  await expect(op).toHaveURL(/\/sign-in/);

  // The next person on the same device sees none of it.
  await signInAs(op, operator2.email, '/today');
  await expect(op.getByText(/saved on this device, waiting to send/)).toHaveCount(0);
  await op.goto('/scan');
  await typeScan(op, s1);
  await expect(op.getByRole('heading', { name: 'Day 0 observation' })).toBeVisible();
  await expect(
    op.getByRole('region', { name: 'Day 0 observation' }).getByText('Saved on this device'),
  ).toHaveCount(0);
  await expect(op.getByRole('button', { name: 'Submit observation' })).toBeVisible();

  // Back to the first operator: their work is still queued for them.
  await op.goto('/account');
  await op.getByRole('button', { name: 'Sign out' }).click();
  await expect(op).toHaveURL(/\/sign-in/);
  await signInAs(op, operator.email, '/today');
  await expect(
    op.getByText('1 record is saved on this device, waiting to send.', { exact: false }),
  ).toBeVisible();
  await op.unroute('**/samples/**');

  // QA-009: split the sample; each child has its own ID and history.
  const s1Row = must(await db.from('samples').select('id').eq('code', s1).single(), 's1');
  await op.goto(`/samples/${s1Row.id}`);
  await op.getByText('Split into child samples', { exact: true }).click();
  await op.getByLabel('How many child samples').fill('2');
  await op.getByLabel('Why it is split').fill('Retained portion for re-testing');
  await op.getByRole('button', { name: 'Split sample' }).click();
  await expect(op.getByRole('link', { name: `FB-${program.code}-R001-S02` })).toBeVisible();
  await expect(op.getByRole('link', { name: `FB-${program.code}-R001-S03` })).toBeVisible();
  await expect(
    op.getByText(/Split into FB-.*-R001-S02, FB-.*-R001-S03: Retained portion for re-testing/),
  ).toBeVisible();
  await op.getByRole('link', { name: `FB-${program.code}-R001-S02` }).click();
  await expect(
    op.getByText(/Split from FB-.*-R001-S01: Retained portion for re-testing/),
  ).toBeVisible();
  await expect(op.getByText('Split from', { exact: true })).toBeVisible();

  // QA-048: the parent is destroyed; its later observations are Not applicable, with the reason.
  await op.goto(`/samples/${s1Row.id}`);
  await op.getByText('End this sample', { exact: true }).click();
  await op.getByLabel('What happened to it').selectOption('destroyed');
  await op.getByLabel('Reason').fill('Panel cracked during the thickness measurement');
  await op.getByRole('button', { name: 'End sample' }).click();
  await expect(
    op.getByText('Destroyed: Panel cracked during the thickness measurement.', { exact: false }),
  ).toBeVisible();
  await expect(
    op.getByText(`Sample ${s1} destroyed: Panel cracked during the thickness measurement`).first(),
  ).toBeVisible();
  await expect(op.getByText('Not applicable').first()).toBeVisible();
  await expectNoA11yViolations(op);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(op, testInfo, 'm6-sample');

  // Incident with a safety stop on the run.
  await op.goto(`/runs/${program.runId}`);
  await op.getByText('Report an incident', { exact: true }).click();
  await op.getByLabel('What happened').fill('Solvent vapour alarm in the coating booth');
  await op.getByLabel('What you did').fill('Stopped the line and ventilated');
  await op.getByLabel('A safety stop condition was reached and work was stopped').check();
  await op.getByRole('button', { name: 'Report incident' }).click();
  await expect(op.getByText('Incident reported.')).toBeVisible();
  await expect(op.getByText('Safety stop', { exact: true })).toBeVisible();
  await expect(op.getByText('Solvent vapour alarm in the coating booth')).toBeVisible();

  // A supervisor reprints the labels with a reason, and reassigns the run.
  const sup = await (await browser.newContext()).newPage();
  await signInAs(sup, supervisor.email, `/runs/${program.runId}`);
  const reprint = await sup.request.get(`/runs/${program.runId}/labels?reason=Label%20smudged`);
  expect(reprint.status()).toBe(200);
  await sup.getByLabel('Person', { exact: true }).selectOption({ label: operator2.email });
  const assign = sup.getByRole('region', { name: 'Assigned to', exact: true });
  await assign.getByRole('button', { name: 'Save' }).click();
  // Wait for the save to finish before reloading (a reload could cancel it).
  await expect(assign.getByRole('status')).toBeVisible({ timeout: 15_000 });
  await sup.reload();
  await expect(sup.getByText(`Assigned to ${operator2.email}.`)).toBeVisible();
  await expectNoA11yViolations(sup);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(sup, testInfo, 'm6-run');
});
