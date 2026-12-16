import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { buildRelease } from '../packages/domain/src/release';
import { loadSnapshot } from '../apps/worker/src/jobs/release';
import { drainJobs } from './support/jobs';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Video evidence (spec: field type "video", operator step 4, media upload queue): a designer can require a short video on an observation day.
 * The operator records it with the in-app camera (no sound, at most 60 s); the observation can't
 * be submitted without it, the video is sent before the observation, and the data reviewer plays
 * it on the review page. Chromium's fake camera only: WebKit has no camera in tests.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a required video is recorded, sent and played back in review', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({ videoDays: [0] });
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

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, '/scan');
  await page.getByLabel('Or type the sample ID').fill(`FB-${program.code}-R001-S01`);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(page.getByRole('heading', { name: 'Day 0 observation' })).toBeVisible();
  await expect(
    page.getByText('Record the required video: up to 60 seconds, no sound.'),
  ).toBeVisible();

  await page.getByRole('group', { name: 'Blistering', exact: true }).getByLabel('No').check();
  await page.getByLabel('Blistering density').fill('0');
  await page.getByLabel('Adhesion rating').fill('5');
  await page.getByLabel('Gloss change').fill('0');
  await page.getByRole('button', { name: 'Open camera' }).click();
  await page.getByRole('button', { name: 'Take photo', disabled: false }).click();
  await expect(
    page.getByText(/Photo quality is fine|Keep this photo anyway/).first(),
  ).toBeVisible();
  const reason = page.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Test camera: small synthetic frame');

  // Without the video the observation is not submitted.
  await page.getByRole('button', { name: 'Submit observation' }).click();
  await expect(page.getByText('Record the required video before submitting.')).toBeVisible();

  // Record about two seconds with the in-app camera.
  await page.getByRole('button', { name: 'Start video camera' }).click();
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByText(/Recording \d+ s of 60 s/)).toBeVisible();
  await page.waitForTimeout(2_000);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText(/Kept: \d+(\.\d+)? s/)).toBeVisible();
  await expect(page.getByLabel('Recorded video')).toBeVisible();
  await expect(page.getByText('Record the required video before submitting.')).toBeHidden();
  await captureReviewScreenshots(page, testInfo, 'video-recorded');

  // The video goes up as a resumable upload. Cut the connection on its first chunk: the
  // observation stays saved on this device, and sending again asks the server how far it got
  // (HEAD) and continues the same upload instead of starting over.
  const tus: string[] = [];
  let cut = false;
  await page.route('**/storage/v1/upload/resumable/sign**', async (route) => {
    const method = route.request().method();
    tus.push(method);
    if (method === 'PATCH' && !cut) {
      cut = true;
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Submit observation' }).click();
  await expect(page.getByText('Saved on this device').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Send now' }).click();
  const received = page.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' });
  await expect(received).toBeVisible({ timeout: 30_000 });
  expect(tus).toEqual(['POST', 'PATCH', 'HEAD', 'PATCH']);
  await page.unroute('**/storage/v1/upload/resumable/sign**');
  await expect(received.getByText(/^Received/)).toBeVisible();

  // The server holds a received video for that observation.
  const evidence = must(
    await db
      .from('evidence')
      .select('kind, status, mime_type')
      .eq('run_id', program.runId)
      .eq('kind', 'video'),
    'video evidence',
  );
  expect(evidence).toHaveLength(1);
  expect(evidence[0]?.mime_type).toMatch(/^video\//);

  // The worker (ffmpeg) makes the scrubbed copy and three frames; Claude's check is queued for the
  // frames (no key in tests, so it records that no AI review ran).
  const videoId = must(
    await db.from('evidence').select('id').eq('run_id', program.runId).eq('kind', 'video').single(),
    'video id',
  ).id;
  await expect
    .poll(
      async () => {
        await drainJobs();
        const d = await db
          .from('evidence_derivatives')
          .select('kind, storage_path')
          .eq('evidence_id', videoId)
          .order('kind');
        return (d.data ?? []).map((x) => x.kind);
      },
      { timeout: 60_000 },
    )
    .toEqual(['frame_1', 'frame_2', 'frame_3', 'scrubbed']);
  await expect
    .poll(
      async () => {
        await drainJobs();
        const r = await db
          .from('ai_reviews')
          .select('status, prompt_version')
          .eq('evidence_id', videoId);
        return r.data?.[0] ?? null;
      },
      { timeout: 30_000 },
    )
    .toMatchObject({ status: 'unavailable' });

  // A synthetic release ships the scrubbed video (WebM or MP4, as the browser recorded it), never
  // the original.
  const run = must(
    await db.from('runs').select('revision').eq('id', program.runId).single(),
    'run',
  );
  const release = must(
    await db
      .from('dataset_releases')
      .insert({
        program_id: program.programId,
        version: '0.1',
        release_kind: 'synthetic_demo',
        generator_version: 'fieldbook-release/1',
        rules_version: 'e2e',
      })
      .select('id')
      .single(),
    'release',
  );
  must(
    await db
      .from('release_items')
      .insert({
        release_id: release.id,
        run_id: program.runId,
        included: true,
        reason: 'e2e',
        source_revision: run.revision,
        quality_status: 'verified',
      })
      .select('run_id'),
    'release item',
  );
  const built = await buildRelease(await loadSnapshot(db, release.id));
  const videoFile = built.files.find((f) => /\.(webm|mp4)$/.test(f.path));
  expect(videoFile?.path).toMatch(/^evidence\/FB-.*-day00-\d+\.(webm|mp4)$/);
  const scrubbedPath = must(
    await db
      .from('evidence_derivatives')
      .select('sha256')
      .eq('evidence_id', videoId)
      .eq('kind', 'scrubbed')
      .single(),
    'scrubbed',
  );
  const { createHash } = await import('node:crypto');
  expect(
    createHash('sha256')
      .update(videoFile?.bytes ?? new Uint8Array())
      .digest('hex'),
  ).toBe(scrubbedPath.sha256);

  // The data reviewer plays it.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rp = await (await browser.newContext()).newPage();
  await signInAs(rp, reviewer.email, `/review/${program.runId}`);
  await expect(rp.getByLabel('Video from day 0')).toBeVisible();
  await captureReviewScreenshots(rp, testInfo, 'video-review');
});
