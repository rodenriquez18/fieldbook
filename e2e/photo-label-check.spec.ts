import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * The sample's label in photos (spec: Quality check, "Label visible: QR code detected in the frame;
 * required when the protocol asks for it"; checked "live on the viewfinder, again after capture").
 * Day 0 requires the label. The live check tells the operator it isn't in view (Chromium's fake
 * camera shows no label); a photo of another sample's label and one without a label are refused
 * with a plain tip; the right label is read and stored with the photo. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

// The web app's QR library (the one that prints the labels), loaded from its own dependencies.
const QRCode = createRequire(new URL('../apps/web/package.json', import.meta.url))('qrcode') as {
  toBuffer: (text: string, o: { width: number; margin: number }) => Promise<Buffer>;
};

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

const NO_LABEL = "The sample's QR label isn't in the photo";
const WRONG_LABEL = "This is another sample's label";

async function fillDay0(page: Page) {
  await expect(page.getByRole('heading', { name: 'Day 0 observation' })).toBeVisible();
  await page.getByRole('group', { name: 'Blistering', exact: true }).getByLabel('No').check();
  await page.getByLabel('Blistering density').fill('0');
  await page.getByLabel('Adhesion rating').fill('5');
  await page.getByLabel('Gloss change').fill('0');
}

async function pick(page: Page, name: string, buffer: Buffer) {
  await page
    .getByLabel(/Or use your phone's camera app/)
    .setInputFiles({ name, mimeType: 'image/png', buffer });
  await expect(page.getByAltText('Photo preview')).toBeVisible();
}

test('the label is checked live, after capture and when the photo is registered', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({ labelDays: [0] });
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
  const sampleCode = `FB-${program.code}-R001-S01`;
  const qr = (text: string) => QRCode.toBuffer(text, { width: 1800, margin: 4 });

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, '/scan');
  await page.getByLabel('Or type the sample ID').fill(sampleCode);
  await page.getByRole('button', { name: 'Open sample' }).click();
  await expect(page).toHaveURL(/\/samples\/[0-9a-f-]+\?scan=typed/);
  const sampleUrl = page.url();
  await fillDay0(page);

  // Live on the viewfinder: the fake camera shows no label.
  await page.getByRole('button', { name: 'Open camera' }).click();
  await expect(page.getByTestId('live-check')).toContainText(NO_LABEL, { timeout: 10_000 });
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'photo-label-live');
  // After capture, too.
  await page.getByRole('button', { name: 'Take photo', disabled: false }).click();
  await expect(page.getByText(NO_LABEL)).toBeVisible();

  // Another sample's label is caught.
  await page.goto(sampleUrl);
  await fillDay0(page);
  await pick(page, 'other.png', await qr(`FB-${program.code}-R001-S09`));
  await expect(page.getByText(WRONG_LABEL)).toBeVisible();

  // The right label is read; the photo is kept and the code is stored with it.
  await page.goto(sampleUrl);
  await fillDay0(page);
  await pick(page, 'label.png', await qr(sampleCode));
  await expect(page.getByText(NO_LABEL)).toBeHidden();
  await expect(page.getByText(WRONG_LABEL)).toBeHidden();
  // A plain white label card trips the brightness check; keep it with a reason (flagged).
  const reason = page.getByLabel(/Keep this photo anyway/);
  if (await reason.isVisible()) await reason.fill('Test image: label card on white');
  await page.getByRole('button', { name: 'Submit observation' }).click();
  const received = page.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' });
  await expect(received).toBeVisible({ timeout: 30_000 });
  const photo = must(
    await db
      .from('evidence')
      .select('quality')
      .eq('run_id', program.runId)
      .eq('kind', 'photo')
      .single(),
    'photo',
  );
  expect((photo.quality as { label_code?: string }).label_code).toBe(sampleCode);
});
