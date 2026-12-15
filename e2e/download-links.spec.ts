import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { admin, createMember, signInAs } from './support/auth';
import { copyProgram000 } from './support/program';
import { totp } from './support/totp';

/**
 * Buyer download links (spec: Dataset Studio > Delivery): an admin creates a time-limited link
 * for a released real dataset; a buyer who never signs in opens it and downloads a file; the
 * download is logged; revoking the link stops it. Release building and publishing are covered by
 * m12; here the released row and its stored file are set up directly. The data is SYNTHETIC
 * (a copy of Program 000 typed as real for the test only) and never leaves the local stack.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

async function enrolMfa(page: Page) {
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
}

test('an admin sends a buyer a logged, revocable download link', async ({ browser }) => {
  const db = admin();
  const program = await copyProgram000({ real: true });
  const prefix = randomUUID();
  const csv = 'run,outcome\nR001,failed\n';
  const up = await db.storage
    .from('releases')
    .upload(`${prefix}/data/outcomes.csv`, Buffer.from(csv), { contentType: 'text/csv' });
  expect(up.error).toBeNull();
  const release = await db
    .from('dataset_releases')
    .insert({
      program_id: program.programId,
      version: '1.0',
      release_kind: 'commercial',
      status: 'released',
      generator_version: 'fieldbook-release/2',
      rules_version: 'e2e',
      manifest: {
        files: [{ path: 'data/outcomes.csv', bytes: csv.length, sha256: 'a'.repeat(64) }],
      },
      manifest_sha256: 'b'.repeat(64),
      storage_prefix: prefix,
      built_at: new Date().toISOString(),
      released_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  expect(release.error).toBeNull();
  const releaseId = release.data?.id ?? '';

  const adminUser = await createMember(['admin'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, adminUser.email, `/releases/${releaseId}`);
  await enrolMfa(page);
  await page.goto(`/releases/${releaseId}`);
  const form = page.getByRole('form', { name: 'Create a download link' });
  await form.getByLabel('Recipient (buyer and person)').fill('Synthetic Lab A, data team');
  await form.getByLabel('Days it stays valid').fill('3');
  await form.getByRole('button', { name: 'Create a download link' }).click();
  const linkBox = form.getByLabel(
    "Copy this link now. Fieldbook doesn't keep it and can't show it again.",
  );
  await expect(linkBox).toHaveValue(/\/d\/[A-Za-z0-9_-]{43}$/);
  const link = await linkBox.inputValue();

  // The buyer has no account and no session.
  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto(link);
  await expect(buyer.getByRole('heading', { level: 1 })).toContainText('version 1.0');
  await expect(buyer.getByText('Synthetic Lab A, data team')).toBeVisible();
  const href =
    (await buyer.getByRole('link', { name: 'data/outcomes.csv' }).getAttribute('href')) ?? '';
  const file = await buyer.request.get(href);
  expect(file.status()).toBe(200);
  expect(await file.text()).toBe(csv);
  // A path outside the manifest is refused.
  expect((await buyer.request.get(href.replace('outcomes.csv', 'secret.csv'))).status()).toBe(404);

  await page.reload();
  const row = page.getByRole('listitem').filter({ hasText: 'Synthetic Lab A, data team' });
  await expect(row).toContainText('1 download');
  await row.getByRole('button', { name: 'Revoke' }).click();
  await expect(row.getByText('Revoked')).toBeVisible();

  await buyer.reload();
  await expect(
    buyer.getByRole('heading', { name: "This download link doesn't work" }),
  ).toBeVisible();
  expect((await buyer.request.get(href)).status()).toBe(404);

  // A made-up token shows the same page.
  await buyer.goto(`/d/${'x'.repeat(43)}`);
  await expect(
    buyer.getByRole('heading', { name: "This download link doesn't work" }),
  ).toBeVisible();
});
