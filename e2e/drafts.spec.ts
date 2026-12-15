import { expect, test } from '@playwright/test';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Drafts on the device (spec: Operator experience; EC-01 "Draft autosaves every few seconds and
 * restores on reopen"; QA-043 drafts are per user). A half-filled production log survives a reload;
 * another operator signing in on the same phone doesn't see it; submitting clears it.
 * SYNTHETIC data only.
 */
test.setTimeout(120_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('EC-01 and QA-043: drafts autosave, restore, stay per user and clear on submit', async ({
  browser,
}) => {
  const program = await copyProgram000();
  const db = admin();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const first = await memberOf(program.orgId, program.orgCode, ['operator']);
  const second = await memberOf(program.orgId, program.orgCode, ['operator']);
  const api = await apiAs(owner.email);
  const ag = await db
    .from('agreements')
    .select('terms_sha256')
    .eq('id', program.agreementId)
    .single();
  await api.rpc('accept_agreement', {
    p_agreement: program.agreementId,
    p_full_name: 'Synthetic Owner',
    p_job_title: 'Company owner',
    p_terms_sha256: ag.data?.terms_sha256 ?? '',
    p_ip: '127.0.0.1',
    p_user_agent: 'e2e',
  });
  await api.rpc('commit_run', { p_run: program.runId });

  // One shared phone (one browser context) used by two operators in turn.
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInAs(page, first.email, `/runs/${program.runId}`);
  await page.getByLabel('Actual Cure temperature').fill('25.6');
  await page.getByLabel('Actual Humidity exposure').fill('89.5');
  // Autosave runs a moment after typing stops.
  await page.waitForTimeout(3000);
  await page.reload();
  await expect(page.getByText('Your unsent values were restored from this device.')).toBeVisible();
  await expect(page.getByLabel('Actual Cure temperature')).toHaveValue('25.6');
  await expect(page.getByLabel('Actual Humidity exposure')).toHaveValue('89.5');

  // QA-043: the next operator on the same phone sees an empty form.
  await signInAs(page, second.email, `/runs/${program.runId}`);
  await expect(page.getByLabel('Actual Cure temperature')).toHaveValue('');
  await expect(page.getByText('Your unsent values were restored from this device.')).toHaveCount(0);

  // The first operator comes back, finishes and submits; the draft is gone afterwards.
  await signInAs(page, first.email, `/runs/${program.runId}`);
  await expect(page.getByLabel('Actual Cure temperature')).toHaveValue('25.6');
  await page.getByLabel('Actual Coating thickness').fill('101');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();
  const left = await page.evaluate(
    (userId) =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open(`fieldbook-drafts-${userId}`, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('drafts', { keyPath: 'key' });
        req.onsuccess = () => {
          const count = req.result.transaction('drafts').objectStore('drafts').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
    first.userId,
  );
  expect(left).toBe(0);
  await context.close();
});
