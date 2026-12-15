import { expect, test, type Browser, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { drainJobs } from './support/jobs';
import { copyProgram000, memberOf, type SliceProgram } from './support/program';

/**
 * M7 evidence capture, through the screens (synthetic Program 000 copies):
 * - QA-023: with the camera permission denied (as on an iPhone that said no), the phone's own
 *   camera is offered through a file picker; the photo is accepted and marked for review.
 * - QA-011: the photo upload drops once; it resumes by itself and nothing is lost.
 * - QA-010: the same photo submitted on two runs is flagged as a duplicate.
 * - QA-012: with no Claude review available, the evidence is kept and the reviewer works as usual.
 * - QA-044: another company can't fetch an original by its storage path.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

interface Setup {
  program: SliceProgram;
  operator: { email: string };
  sampleCode: string;
}

/** Timestamped progress lines in the CI log, so a hang shows where it happened. */
const t0 = Date.now();
const mark = (label: string) =>
  console.warn(`M7 STEP ${((Date.now() - t0) / 1000).toFixed(1)}s ${label}`);

/** A committed run with its production logged by the operator, so day 0 is due. */
async function producedRun(browser: Browser): Promise<Setup> {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const db = admin();
  const api = await apiAs(owner.email);
  const ag = must(
    await db.from('agreements').select('terms_sha256').eq('id', program.agreementId).single(),
    'agreement',
  );
  must(
    await api.rpc('accept_agreement', {
      p_agreement: program.agreementId,
      p_full_name: 'Synthetic Owner',
      p_job_title: 'Company owner',
      p_terms_sha256: ag.terms_sha256 ?? '',
      p_ip: '127.0.0.1',
      p_user_agent: 'e2e',
    }),
    'accept',
  );
  must(await api.rpc('commit_run', { p_run: program.runId }), 'commit');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  await page.getByLabel('Actual Cure temperature').fill('25');
  await page.getByLabel('Actual Humidity exposure').fill('90');
  await page.getByLabel('Actual Coating thickness').fill('100');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  const sampleCode = `FB-${program.code}-R001-S01`;
  await expect(page.getByText(sampleCode)).toBeVisible();
  await page.context().close();
  return { program, operator, sampleCode };
}

/** A JPEG made in the browser (synthetic test card), 1,800 × 1,200. */
async function testPhoto(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1800;
    c.height = 1200;
    const x = c.getContext('2d') as CanvasRenderingContext2D;
    x.fillStyle = '#8a8a8a';
    x.fillRect(0, 0, 1800, 1200);
    x.fillStyle = '#c9c9c9';
    for (let i = 0; i < 18; i++) x.fillRect(i * 100, (i % 2) * 600, 100, 600);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1] ?? '';
  });
  return Buffer.from(b64, 'base64');
}

/** Open day 0 on a phone whose camera permission was refused, and submit with a picked photo. */
async function observeWithPickedPhoto(page: Page, sampleCode: string, photo: Buffer) {
  await page.goto('/scan');
  await page.getByLabel('Or type the sample ID').fill(sampleCode);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(page.getByRole('heading', { name: 'Day 0 observation' })).toBeVisible();
  await page.getByRole('group', { name: 'Blistering', exact: true }).getByLabel('No').check();
  await page.getByLabel('Blistering density').fill('0');
  await page.getByLabel('Adhesion rating').fill('5');
  await page.getByLabel('Gloss change').fill('0');
  await page.getByRole('button', { name: 'Open camera' }).click();
  await expect(page.getByText('The camera is not available.', { exact: false })).toBeVisible();
  await page
    .getByLabel(/The camera is not available/)
    .setInputFiles({ name: 'panel.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByText('Taken outside the in-app camera', { exact: false })).toBeVisible();
  const reason = page.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Synthetic test card');
  await page.getByRole('button', { name: 'Submit observation' }).click();
}

/** A page whose browser refuses the camera, as an iPhone does after "Don't Allow". */
async function deniedCameraPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  return context.newPage();
}

test('fallback camera, dropped upload, duplicates, AI unavailable, storage access', async ({
  browser,
  browserName,
}) => {
  // Playwright can't cut WebKit's direct-to-storage upload, so the dropped-upload check (QA-011)
  // runs on Chromium; WebKit (iPhone) still covers the camera fallback and everything else.
  const dropUpload = browserName !== 'webkit';
  const db = admin();
  mark('before run A');
  const a = await producedRun(browser);
  mark('after run A');
  mark('before run B');
  const b = await producedRun(browser);
  mark('after run B');

  // QA-023 + QA-011: camera refused; the picked photo's upload drops once, then resumes by itself.
  mark('before denied camera page');
  const op = await deniedCameraPage(browser);
  mark('after denied camera page');
  const consoleLines: string[] = [];
  op.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text()}`.slice(0, 300)));
  op.on('pageerror', (err) => consoleLines.push(`pageerror: ${err.message}`.slice(0, 300)));
  mark('before signed in A');
  await signInAs(op, a.operator.email, '/today');
  mark('after signed in A');
  mark('before photo made');
  const photo = await testPhoto(op);
  mark('after photo made');
  let dropped = 0;
  if (dropUpload)
    await op.route('**/storage/v1/object/upload/sign/**', (route) => {
      if (dropped === 0) {
        dropped += 1;
        return route.abort('connectionreset');
      }
      return route.continue();
    });
  mark('before observed A');
  await observeWithPickedPhoto(op, a.sampleCode, photo);
  mark('after observed A');
  if (dropUpload) await expect(op.getByText('Saved on this device').first()).toBeVisible();
  const received = op.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' });
  try {
    await expect(received).toBeVisible({ timeout: 45_000 });
  } catch (e) {
    // Diagnostics for CI (artifacts aren't always reachable): what the screen and console said.
    console.warn(
      'M7 DIAG screen:',
      await op.getByRole('region', { name: 'Day 0 observation' }).innerText(),
    );
    console.warn('M7 DIAG console:', consoleLines.join(' | '));
    throw e;
  }
  expect(dropped).toBe(dropUpload ? 1 : 0);
  await expectNoA11yViolations(op);
  const aEvidence = must(
    await db
      .from('evidence')
      .select('id, storage_path, capture_method, status')
      .eq('run_id', a.program.runId)
      .single(),
    'evidence A',
  );
  expect(aEvidence).toMatchObject({ capture_method: 'file_picker', status: 'received' });
  const aFlags = must(
    await db.from('flags').select('kind').eq('run_id', a.program.runId),
    'flags A',
  );
  expect(aFlags.map((f) => f.kind)).toContain('gallery_upload');

  // QA-010: the very same photo on another company's run is flagged as a duplicate.
  const opB = await deniedCameraPage(browser);
  await signInAs(opB, b.operator.email, '/today');
  mark('before observed B');
  await observeWithPickedPhoto(opB, b.sampleCode, photo);
  mark('after observed B');
  await expect(
    opB.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' }),
  ).toBeVisible({ timeout: 45_000 });
  const bFlags = must(
    await db.from('flags').select('kind').eq('run_id', b.program.runId),
    'flags B',
  );
  expect(bFlags.map((f) => f.kind)).toContain('duplicate_evidence');

  // QA-044: company B can't read A's original by its path, through storage or a signed URL.
  const bApi = await apiAs(b.operator.email);
  const download = await bApi.storage.from('evidence-originals').download(aEvidence.storage_path);
  expect(download.error).not.toBeNull();
  const signed = await bApi.storage
    .from('evidence-originals')
    .createSignedUrl(aEvidence.storage_path, 60);
  expect(signed.error).not.toBeNull();
  const listed = await bApi.storage.from('evidence-originals').list(a.program.runId);
  expect(listed.data ?? []).toHaveLength(0);

  // QA-012: the worker processes the photo; Claude isn't available here, so no AI review runs.
  mark('before jobs drained');
  await drainJobs();
  mark('after jobs drained');
  await expect
    .poll(async () => {
      const r = await db
        .from('ai_reviews')
        .select('status')
        .eq('evidence_id', aEvidence.id)
        .maybeSingle();
      return r.data?.status ?? null;
    })
    .toBe('unavailable');
  const after = must(
    await db.from('evidence').select('status, sha256_verified_at').eq('id', aEvidence.id).single(),
    'evidence after',
  );
  expect(after.status).toBe('received');
  expect(after.sha256_verified_at).not.toBeNull();

  // The reviewer sees the photo, Claude's absence explained, and reviews as usual.
  mark('before reviewer');
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  mark('after reviewer');
  const rv = await (await browser.newContext()).newPage();
  await signInAs(rv, reviewer.email, `/review/${b.program.runId}`);
  await expect(
    rv.getByText('Same file already submitted elsewhere', { exact: false }),
  ).toBeVisible();
  await rv.goto(`/review/${a.program.runId}`);
  await expect(rv.getByText(/No notes from Claude \(Claude is not configured/)).toBeVisible();
  await expectNoA11yViolations(rv);
});
