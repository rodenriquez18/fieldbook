import { expect, test, type Locator, type Page } from '@playwright/test';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Production and incident photos (spec: Data model, "Evidence attaches to a run, a sample, an
 * observation or an incident, so production media doesn't need a check-in"; Incidents and safety:
 * an incident carries photos). The operator sends a production photo from the run screen and
 * reports an incident with a photo; both are received and the incident shows its photo.
 * SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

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

test('an operator sends a production photo and reports an incident with a photo', async ({
  browser,
}) => {
  const db = admin();
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const ownerApi = await apiAs(owner.email);
  const ag = await db
    .from('agreements')
    .select('terms_sha256')
    .eq('id', program.agreementId)
    .single();
  expect(
    (
      await ownerApi.rpc('accept_agreement', {
        p_agreement: program.agreementId,
        p_full_name: 'Synthetic Owner',
        p_job_title: 'Company owner',
        p_terms_sha256: ag.data?.terms_sha256 ?? '',
        p_ip: '127.0.0.1',
        p_user_agent: 'e2e',
      })
    ).error,
  ).toBeNull();
  expect((await ownerApi.rpc('commit_run', { p_run: program.runId })).error).toBeNull();

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);

  const production = page.getByRole('region', { name: 'Production photos' });
  await expect(production.getByTestId('production-photo-count')).toHaveText(
    'No production photos yet',
  );
  await takePhoto(page, production, 1);
  await production.getByRole('button', { name: 'Send photo' }).click();
  await expect(production.getByRole('status')).toHaveText('Photo received by Datafield.', {
    timeout: 30_000,
  });
  await expect(production.getByTestId('production-photo-count')).toHaveText('1 production photo');

  const incidents = page.getByRole('region', { name: 'Incidents' });
  await incidents.getByText('Report an incident').click();
  await incidents.getByLabel('What happened').fill('Synthetic spill near the mixer');
  await takePhoto(page, incidents, 2);
  await incidents.getByRole('button', { name: 'Report incident' }).click();
  await expect(incidents.getByText('Incident reported.')).toBeVisible({ timeout: 30_000 });
  await expect(
    incidents.getByRole('listitem').filter({ hasText: 'Synthetic spill near the mixer' }),
  ).toContainText('1 photo');
  // The incident photo is not counted as a production photo.
  await expect(production.getByTestId('production-photo-count')).toHaveText('1 production photo');
  const linked = await db
    .from('incidents')
    .select('incident_evidence ( evidence_id )')
    .eq('run_id', program.runId)
    .single();
  expect(linked.data?.incident_evidence).toHaveLength(1);
});
