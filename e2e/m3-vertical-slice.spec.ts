import { expect, test, type Browser, type Page } from '@playwright/test';
import { rebuildManifestSha256 } from '../apps/worker/src/jobs/release';
import { expectNoA11yViolations } from './support/a11y';
import { admin, createMember, signInAs } from './support/auth';
import { drainJobs } from './support/jobs';
import { copyProgram000, memberOf, type SliceProgram } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M3 vertical slice with the synthetic Program 000 (milestones: M3 items 1-9), end to end through
 * the screens, as five different people:
 * owner accepts the agreement and commits run R001 (terms locked) → operator logs production with
 * target vs actual, prints and scans the label, submits day 0, 7, 14 and 30 observations with
 * in-app photos (Saved on this device → Received) → data review Verified → expert annotates
 * (observed fact with its photo, hypothesis) and confirms the outcome Failed → the run earns in the
 * simulation ledger only → Dataset Studio builds a synthetic release that includes the failed run,
 * and rebuilding it gives the same checksums.
 * QA-005: a failed experiment with complete evidence is verifiable, payable (simulated) and exported.
 * This is also the Gate 1 demo script, run on all four devices; the evaluation file shows the locked
 * prediction ("no blistering by day 30") against the verified outcome (Failed).
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

async function as(browser: Browser, email: string, path: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, email, path);
  return page;
}

async function scanTyped(page: Page, code: string) {
  await page.goto('/scan');
  await page.getByLabel('Or type the sample ID').fill(code);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(page).toHaveURL(/\/samples\/[0-9a-f-]+\?scan=typed/);
}

/** A distinct synthetic panel photo per day (so no two observations share a photo). */
async function panelPhoto(page: Page, day: number): Promise<Buffer> {
  const b64 = await page.evaluate((d) => {
    const c = document.createElement('canvas');
    c.width = 1800;
    c.height = 1200;
    const x = c.getContext('2d') as CanvasRenderingContext2D;
    x.fillStyle = `rgb(${120 + d * 3}, 130, 140)`;
    x.fillRect(0, 0, 1800, 1200);
    x.fillStyle = '#d8d8d8';
    for (let i = 0; i < 18; i++) x.fillRect(i * 100, ((i + d) % 2) * 600, 100, 600);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1] ?? '';
  }, day);
  return Buffer.from(b64, 'base64');
}

async function observe(
  page: Page,
  day: number,
  values: { blistering: boolean; density: string; gloss: string; adhesion?: string },
) {
  await expect(page.getByRole('heading', { name: `Day ${day} observation` })).toBeVisible();
  await page
    .getByRole('group', { name: 'Blistering', exact: true })
    .getByLabel(values.blistering ? 'Yes' : 'No')
    .check();
  await page.getByLabel('Blistering density').fill(values.density);
  if (values.adhesion !== undefined) await page.getByLabel('Adhesion rating').fill(values.adhesion);
  await page.getByLabel('Gloss change').fill(values.gloss);
  // In-app camera: Chromium's fake camera. WebKit (iPhone, iPad) has no camera in tests, so the app
  // offers its fallback: pick a photo, which is kept and flagged as taken outside the in-app camera.
  await page.getByRole('button', { name: 'Open camera' }).click();
  // Wait for the camera to settle: "Take photo" shows disabled while it starts, and WebKit then
  // swaps it for the fallback. Acting on the disabled button raced that swap.
  const take = page.getByRole('button', { name: 'Take photo', disabled: false });
  const unavailable = page.getByText('The camera is not available.', { exact: false });
  await expect(take.or(unavailable)).toBeVisible();
  if (!(await unavailable.isVisible())) await take.click();
  else
    await page.getByLabel(/The camera is not available/).setInputFiles({
      name: `day${day}.jpg`,
      mimeType: 'image/jpeg',
      buffer: await panelPhoto(page, day),
    });
  // Wait for the quality check to finish, then keep a failing frame with a reason (flagged).
  await expect(
    page
      .getByText(/Photo quality is fine|Keep this photo anyway|Taken outside the in-app camera/)
      .first(),
  ).toBeVisible();
  const reason = page.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Test camera: small synthetic frame');
  await page.getByRole('button', { name: 'Submit observation' }).click();
  const received = page.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' });
  await expect(received).toBeVisible({ timeout: 30_000 });
  await expect(received.getByText(/^Received/)).toBeVisible();
}

test.describe('M3 vertical slice: synthetic Program 000', () => {
  let program: SliceProgram;
  let owner: { email: string };
  let operator: { email: string };
  let designer: { email: string };
  let reviewer: { email: string };
  let expert: { email: string };
  let sampleCode: string;

  test.beforeAll(async () => {
    program = await copyProgram000();
    owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
    operator = await memberOf(program.orgId, program.orgCode, ['operator']);
    designer = await createMember(['program_designer'], 'datafield');
    reviewer = await createMember(['data_reviewer'], 'datafield');
    expert = await createMember(['expert_reviewer'], 'datafield');
    sampleCode = `FB-${program.code}-R001-S01`;
  });

  test('full story, including QA-005', async ({ browser }, testInfo) => {
    // 1. The company owner accepts the synthetic agreement and commits to R001 (terms locked).
    const ownerPage = await as(browser, owner.email, '/today');
    await page_click(ownerPage, `Accept the agreement for program ${program.code}`);
    await ownerPage.getByLabel('I have read the agreement and accept it for my company.').check();
    await ownerPage.getByLabel('Your full name').fill('Synthetic Owner');
    await ownerPage.getByLabel('Your job title').fill('Company owner');
    await ownerPage.getByRole('button', { name: 'Accept agreement' }).click();
    await expect(ownerPage.getByText(/^Accepted by Synthetic Owner, Company owner/)).toBeVisible();
    // M5: the signed PDF both sides can download carries the acceptance record.
    const pdfHref = await ownerPage
      .getByRole('link', { name: 'Download signed PDF' })
      .getAttribute('href');
    const signed = await ownerPage.request.get(pdfHref ?? '');
    expect(signed.headers()['content-type']).toBe('application/pdf');
    expect((await signed.body()).subarray(0, 5).toString()).toBe('%PDF-');
    await ownerPage.goto(`/runs/${program.runId}`);
    await ownerPage.getByRole('button', { name: 'Commit to run' }).click();
    await expect(ownerPage.getByText(/Terms locked at commitment/)).toBeVisible();
    await expect(ownerPage.getByText('Synthetic', { exact: true }).first()).toBeVisible();

    // 2. The operator logs production: targets shown, actuals entered (all within tolerance).
    const op = await as(browser, operator.email, '/today');
    await expect(op.getByRole('heading', { name: "Today's work" })).toBeVisible();
    await page_click(op, `Log production for run R001 (program ${program.code})`);
    await expect(op.getByText('Target 25 °C (± 2)')).toBeVisible();
    await op.getByLabel('Actual Cure temperature').fill('26');
    await op.getByLabel('Actual Humidity exposure').fill('91');
    await op.getByLabel('Actual Coating thickness').fill('104');
    await op.getByLabel('Steel panel, 100 × 150 mm').check();
    await expectNoA11yViolations(op);
    await op.getByRole('button', { name: 'Submit production log' }).click();
    await expect(op.getByText(sampleCode)).toBeVisible();

    // 3. Labels: a PDF for the run; the label is scanned (typed fallback here, flagged).
    const pdf = await op.request.get(`/runs/${program.runId}/labels`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

    // 4. Day 0 observation.
    await scanTyped(op, sampleCode);
    await expectNoA11yViolations(op);
    if (testInfo.project.name === 'desktop-chromium')
      await captureReviewScreenshots(op, testInfo, 'm3-observation-form');
    await observe(op, 0, { blistering: false, density: '0', adhesion: '5', gloss: '0' });

    // 5. Simulated time (synthetic only), then day 7 (blistering), day 14 and day 30.
    const des = await as(browser, designer.email, `/programs/${program.programId}`);
    const producedAt = async () =>
      (await admin().from('runs').select('produced_at').eq('id', program.runId).single()).data
        ?.produced_at;
    const simulate = async (days: number) => {
      const before = await producedAt();
      await des.goto(`/programs/${program.programId}`);
      await des.getByLabel('Days to simulate').fill(String(days));
      await des.getByRole('button', { name: 'Simulate days passing' }).click();
      await expect.poll(producedAt).not.toBe(before);
    };
    await simulate(7);
    await scanTyped(op, sampleCode);
    await observe(op, 7, { blistering: true, density: '2', gloss: '-12' });
    await simulate(7);
    await scanTyped(op, sampleCode);
    await observe(op, 14, { blistering: true, density: '3', gloss: '-20' });
    await simulate(16);
    await scanTyped(op, sampleCode);
    await observe(op, 30, { blistering: true, density: '4', adhesion: '2', gloss: '-30' });

    // 6. The operator proposes the outcome Failed.
    await op.goto(`/runs/${program.runId}`);
    await op.getByLabel('Failed').check();
    await op.getByRole('button', { name: 'Propose this outcome' }).click();
    await expect(op.getByText('You proposed: Failed. A reviewer confirms it.')).toBeVisible();

    // The worker verifies checksums and makes the derivatives.
    await drainJobs();

    // 7. Data review: Verified (outcome confirmed Failed); then the expert.
    const rev = await as(browser, reviewer.email, `/review/${program.runId}`);
    await expect(rev.getByText('Day 7')).toBeVisible();
    await expect(rev.getByText('Sample ID typed').first()).toBeVisible();
    await expectNoA11yViolations(rev);
    if (testInfo.project.name === 'desktop-chromium')
      await captureReviewScreenshots(rev, testInfo, 'm3-review');
    await rev.getByRole('button', { name: 'Submit data review' }).click();
    await expect(
      rev.getByText('Data review is done. Waiting for an expert reviewer.'),
    ).toBeVisible();

    const exp = await as(browser, expert.email, `/review/${program.runId}`);
    // Typing before the page has hydrated is lost on slower WebKit runs: retype until the form
    // has registered the statement (the button is enabled only then).
    await statementUntilEnabled(exp, 'Blistering at day 7');
    await exp.getByLabel('Day 7 photo').check();
    await exp.getByRole('button', { name: 'Save annotation' }).click();
    await expect(exp.getByText('Blistering at day 7')).toBeVisible();
    await exp.getByLabel('Level of knowledge').selectOption('hypothesis');
    await statementUntilEnabled(exp, 'Moisture ingress at 90 % RH');
    await exp.getByRole('combobox', { name: /^Confidence/ }).selectOption('medium');
    await exp.getByRole('button', { name: 'Save annotation' }).click();
    await expect(exp.getByText('Moisture ingress at 90 % RH')).toBeVisible();
    await exp.getByLabel('Outcome (confirm or change)').selectOption('failed');
    await exp.getByRole('button', { name: 'Submit expert verification' }).click();
    await expect(exp.getByText('Expert verified')).toBeVisible();
    await expect(exp.getByText('Verified', { exact: true }).first()).toBeVisible();
    await expect(exp.getByText('Failed', { exact: true }).first()).toBeVisible();

    // 8. Money: QA-005 + QA-053. Earned in full and payable, in the simulation ledger only.
    const db = admin();
    const sim = await db
      .from('simulation_ledger_entries')
      .select('kind, amount_minor')
      .eq('program_id', program.programId)
      .order('kind');
    expect(sim.data).toEqual([
      { kind: 'earned', amount_minor: 100000 },
      { kind: 'payable', amount_minor: 100000 },
    ]);
    const real = await db.from('ledger_entries').select('id').eq('program_id', program.programId);
    expect(real.data).toEqual([]);
    await des.goto(`/programs/${program.programId}`);
    await expect(des.getByText('Payable (simulated)')).toBeVisible();

    // 9. Dataset Studio: a synthetic release that includes the failed but verified run.
    await des.getByRole('button', { name: 'Build release 1.0' }).click();
    await expect(des).toHaveURL(/\/releases\/[0-9a-f-]+$/);
    const releaseId = des.url().split('/').at(-1) ?? '';
    await expect
      .poll(
        async () => {
          await drainJobs();
          const r = await db.from('dataset_releases').select('status').eq('id', releaseId).single();
          return r.data?.status;
        },
        { timeout: 90_000, intervals: [1000, 2000, 5000] },
      )
      .toBe('built');
    await des.reload();
    await expect(des.getByText('Built', { exact: true })).toBeVisible();
    await expect(
      des.getByRole('link', { name: `evidence/${sampleCode}-day07-1.jpg` }),
    ).toBeVisible();
    await expect(des.getByText('R001 · verified')).toBeVisible();
    await expectNoA11yViolations(des);
    if (testInfo.project.name === 'desktop-chromium')
      await captureReviewScreenshots(des, testInfo, 'm3-release');

    const experiments = await des.request.get(`/releases/${releaseId}/files/experiments.csv`);
    expect(experiments.status()).toBe(200);
    const csv = await experiments.text();
    // Generator v2: run, protocol version, condition, manufacturer, produced, outcome, quality, partial, expert.
    expect(csv).toMatch(
      new RegExp(`^R001,1,C2,MFR-001,[^,]+,failed,verified,false,verified,`, 'm'),
    );
    const readme = await (await des.request.get(`/releases/${releaseId}/files/README.md`)).text();
    expect(readme).toContain('SYNTHETIC DEMO DATA');
    // Demo script: the evaluation file shows the locked prediction ("no blistering by day 30")
    // against the verified outcome (Failed).
    const evaluation = (await (
      await des.request.get(`/releases/${releaseId}/files/model_predictions.json`)
    ).json()) as {
      synthetic: boolean;
      predictions: { predictions: Record<string, { no_blistering_day_30: boolean }> }[];
      verified_outcomes_by_condition: Record<string, string[]>;
    };
    expect(evaluation.synthetic).toBe(true);
    expect(evaluation.predictions[0]?.predictions.C2?.no_blistering_day_30).toBe(true);
    expect(evaluation.verified_outcomes_by_condition.C2).toEqual(['R001: failed']);

    // QA-056 / QA-036 baseline: rebuilding from the pinned sources gives the same manifest.
    const recorded = await db
      .from('dataset_releases')
      .select('manifest_sha256')
      .eq('id', releaseId)
      .single();
    expect(await rebuildManifestSha256(db, releaseId)).toBe(recorded.data?.manifest_sha256);

    // Manufacturers never see releases.
    const denied = await op.request.get(`/releases/${releaseId}/files/README.md`, {
      maxRedirects: 0,
    });
    expect(denied.status()).toBe(404);
  });
});

/** Fill the annotation statement until the form has registered it (hydration-safe). */
async function statementUntilEnabled(page: Page, text: string) {
  await expect(async () => {
    await page.getByLabel('Statement').fill(text);
    await expect(page.getByRole('button', { name: 'Save annotation' })).toBeEnabled({
      timeout: 1000,
    });
  }).toPass({ timeout: 30_000 });
}

/** Click a task row by its visible text. */
async function page_click(page: Page, text: string) {
  await page
    .getByRole('link', { name: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .click();
}
