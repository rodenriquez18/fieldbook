import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M15 checklist tasks and retained samples (spec: Instructions and checklist > manual tasks with
 * proof upload; Detection and audit controls > retained-sample re-testing). A designer turns on
 * retained samples (1 in 1, so the run is always picked) and adds a task that needs proof. When
 * production is logged, the run is picked: a "ship retained sample" task and an audit appear. The
 * operator uploads proof and completes both; the designer opens the proof; another company sees
 * nothing. SYNTHETIC data only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

const pdf = Buffer.from('%PDF-1.4\n% synthetic courier receipt for an e2e test\n%%EOF\n');

test('manual tasks with proof, and a randomly picked retained sample', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const db = admin();
  const designer = await createMember(['program_designer'], 'datafield');
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const stranger = await createMember(['company_owner', 'operator']);

  // The designer turns retained samples on (1 in 1) and adds a task that needs proof.
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}`);
  await expect(des.getByTestId('retained-share')).toHaveText(
    'Off: no runs are picked for re-testing',
  );
  await des.getByLabel('Pick 1 in how many runs', { exact: true }).fill('1');
  await des.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(des.getByTestId('retained-share')).toHaveText(
    '1 in every run is picked at random for re-testing',
  );
  await des.goto(`/programs/${program.programId}/manufacturers/${program.orgId}`);
  const section = des.getByRole('region', { name: 'Checklist tasks' });
  await section.getByLabel('Task', { exact: true }).fill('Send the coating safety data sheet');
  await section
    .getByLabel('Instructions', { exact: true })
    .fill('Upload the current SDS as a PDF.');
  await section.getByLabel('Ask for proof (PDF, JPEG or PNG)').check();
  await section.getByRole('button', { name: 'Add task' }).click();
  await expect(
    section.getByRole('link', { name: /Send the coating safety data sheet/ }),
  ).toBeVisible();

  // The owner commits and the operator logs production: the run is picked for re-testing.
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
  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  const sampleCode = `FB-${program.code}-R001-S01`;
  await expect(op.getByText(sampleCode)).toBeVisible();
  const audit = must(
    await db.from('audits').select('kind, status').eq('run_id', program.runId).single(),
    'audit',
  );
  expect(audit).toEqual({ kind: 'retained_sample', status: 'open' });

  // Both tasks are in the operator's list.
  await op.goto('/tasks');
  await expect(op.getByRole('link', { name: /Send the coating safety data sheet/ })).toBeVisible();
  await expect(
    op.getByRole('link', { name: new RegExp(`Ship retained sample ${sampleCode} to Datafield`) }),
  ).toBeVisible();

  // The manual task: proof first, then done.
  await op.getByRole('link', { name: /Send the coating safety data sheet/ }).click();
  await expect(
    op.getByRole('heading', { name: 'Send the coating safety data sheet' }),
  ).toBeVisible();
  await expect(op.getByRole('button', { name: 'Mark as done' })).toHaveCount(0);
  await expectNoA11yViolations(op);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(op, testInfo, 'm15-checklist-task');
  await op.getByLabel('Proof file (PDF, JPEG or PNG, up to 20 MB)').setInputFiles({
    name: 'sds.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await op.getByRole('button', { name: 'Upload proof' }).click();
  await expect(op.getByRole('link', { name: 'sds.pdf' })).toBeVisible();
  await op.getByLabel('Note (optional)').fill('Rev 4');
  await op.getByRole('button', { name: 'Mark as done' }).click();
  await expect(op.getByText('Done', { exact: true })).toBeVisible();

  // The retained sample: shipped, with the courier receipt as proof.
  await op.goto('/tasks');
  await op.getByRole('link', { name: new RegExp(`Ship retained sample ${sampleCode}`) }).click();
  await expect(op.getByText('Retained sample', { exact: true })).toBeVisible();
  await op.getByLabel('Proof file (PDF, JPEG or PNG, up to 20 MB)').setInputFiles({
    name: 'courier-receipt.pdf',
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await op.getByRole('button', { name: 'Upload proof' }).click();
  await expect(op.getByRole('link', { name: 'courier-receipt.pdf' })).toBeVisible();
  await op.getByRole('button', { name: 'Mark as done' }).click();
  await expect(op.getByText('Done', { exact: true })).toBeVisible();
  await op.goto('/tasks');
  await expect(op.getByRole('link', { name: /Ship retained sample|Send the coating/ })).toHaveCount(
    0,
  );

  // The designer opens the proof (a short-lived signed link).
  const items = must(
    await db
      .from('checklist_items')
      .select('id, status, proof_received_at')
      .eq(
        'assignment_id',
        must(await db.from('runs').select('assignment_id').eq('id', program.runId).single(), 'run')
          .assignment_id ?? '',
      ),
    'items',
  );
  expect(items.map((i) => i.status)).toEqual(['done', 'done']);
  const proof = await des.request.get(`/checklist/${items[0]?.id}/proof`, { maxRedirects: 0 });
  expect(proof.status()).toBe(303);
  expect(proof.headers().location).toContain('/storage/v1/object/sign/checklist-proofs/');

  // Another company sees neither the task nor its proof.
  const other = await (await browser.newContext()).newPage();
  await signInAs(other, stranger.email);
  const page = await other.goto(`/checklist/${items[0]?.id}`);
  expect(page?.status()).toBe(404);
  const denied = await other.request.get(`/checklist/${items[0]?.id}/proof`, { maxRedirects: 0 });
  expect(denied.status()).toBe(404);
});
