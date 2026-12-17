import { expect, test, type Locator, type Page } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Photos and short videos at a step (Sam's process protocol: "photograph the scale"; at the hand
 * squeeze call, "photo and short video with the QR label in frame"; ADR 0009): a step that asks for
 * them can't be saved without them; they are sent from the step card and attached when it is saved;
 * the reviewer sees how many each step has. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function syntheticJpeg(page: Page, shade: number): Promise<Buffer> {
  const b64 = await page.evaluate((s) => {
    const c = document.createElement('canvas');
    c.width = 1800;
    c.height = 1200;
    const x = c.getContext('2d') as CanvasRenderingContext2D;
    x.fillStyle = `rgb(${110 + s}, 130, 140)`;
    x.fillRect(0, 0, 1800, 1200);
    x.fillStyle = '#d8d8d8';
    for (let i = 0; i < 18; i++) x.fillRect(i * 100, (i % 2) * 600, 100, 600);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1] ?? '';
  }, shade);
  return Buffer.from(b64, 'base64');
}

/** Take a photo in the in-app camera, or pick one where the camera isn't available. */
async function takePhoto(page: Page, scope: Locator, shade: number) {
  await scope.getByRole('button', { name: 'Open camera' }).click();
  const take = scope.getByRole('button', { name: 'Take photo', disabled: false });
  const unavailable = scope.getByText('The camera is not available.', { exact: false });
  await expect(take.or(unavailable)).toBeVisible();
  if (!(await unavailable.isVisible())) await take.click();
  else
    await scope.getByLabel(/The camera is not available/).setInputFiles({
      name: `photo${shade}.jpg`,
      mimeType: 'image/jpeg',
      buffer: await syntheticJpeg(page, shade),
    });
  await expect(
    scope
      .getByText(/Photo quality is fine|Keep this photo anyway|Taken outside the in-app camera/)
      .first(),
  ).toBeVisible();
  const reason = scope.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Test camera: synthetic frame');
}

test('the scale photo and the hand-squeeze video are taken at their steps', async ({ browser }) => {
  const program = await copyProgram000({
    runSteps: [
      {
        instruction: 'Weigh each ingredient and photograph the scale',
        title: 'Weigh',
        photo_required: true,
      },
      {
        instruction: 'Squeeze a handful; photo and short video with the label in frame',
        title: 'Hand squeeze call',
        photo_required: true,
        video_required: true,
      },
    ],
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

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);

  // Step 1: the scale photo.
  const weigh = page.getByTestId('step-1');
  await weigh.getByRole('button', { name: 'Save step 1. Weigh' }).click();
  await expect(weigh.getByRole('alert')).toContainText(
    'Take and send the photo for this step first.',
  );
  await takePhoto(page, weigh, 10);
  await weigh.getByRole('button', { name: 'Send this photo' }).click();
  await expect(weigh.getByRole('status').first()).toContainText('Photo sent');
  await expect(weigh.getByTestId('step-media-1')).toContainText('1 photo, no videos');
  await weigh.getByRole('button', { name: 'Save step 1. Weigh' }).click();
  await expect(weigh.getByRole('status')).toContainText('1 photo, no videos');

  // Step 2: a photo and a short video.
  const call = page.getByTestId('step-2');
  await takePhoto(page, call, 30);
  await call.getByRole('button', { name: 'Send this photo' }).click();
  await expect(call.getByTestId('step-media-2')).toContainText('1 photo, no videos');
  await call.getByRole('button', { name: 'Save step 2. Hand squeeze call' }).click();
  await expect(call.getByRole('alert')).toContainText('Record and send the short video');
  await call.getByRole('button', { name: 'Start video camera' }).click();
  await call.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(call.getByText(/Recording \d+ s of 60 s/)).toBeVisible();
  await page.waitForTimeout(1500);
  await call.getByRole('button', { name: 'Stop' }).click();
  await expect(call.getByLabel('Recorded video')).toBeVisible();
  await call.getByRole('button', { name: 'Send this video' }).click();
  await expect(call.getByTestId('step-media-2')).toContainText('1 photo, 1 video');
  await call.getByRole('button', { name: 'Save step 2. Hand squeeze call' }).click();
  await expect(call.getByRole('status').first()).toContainText('1 photo, 1 video');

  const links = must(
    await db
      .from('run_step_evidence')
      .select('evidence ( kind, run_id, status )')
      .in(
        'step_record_id',
        must(
          await db.from('run_step_records').select('id').eq('run_id', program.runId),
          'records',
        ).map((r) => r.id),
      ),
    'links',
  );
  expect(links.map((l) => (l.evidence as unknown as { kind: string }).kind).sort()).toEqual([
    'photo',
    'photo',
    'video',
  ]);

  // The reviewer sees each step's photos and video.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  const timeline = rev.getByRole('region', { name: 'Steps as recorded' });
  await expect(timeline).toContainText('1 photo, 1 video');
  await expect(timeline).toContainText('1 photo, no videos');
});
