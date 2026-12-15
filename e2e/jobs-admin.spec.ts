import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, createMember, signInAs } from './support/auth';
import { totp } from './support/totp';

/**
 * Background jobs admin view (spec: Architecture and background jobs: "a manual retry button in
 * the admin view, plus a list of stuck and failed jobs"). An admin with two-step sign-in sees a job
 * that ran out of attempts and retries it; the retry is audited. Other staff can't open the page.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('an admin retries a job that ran out of attempts', async ({ browser }) => {
  const db = admin();
  // A uniquely named job type so parallel workers and other tests never touch it.
  // Job types are letters and underscores only.
  const suffix = Array.from(randomUUID().replaceAll('-', '').slice(0, 10), (c) =>
    String.fromCharCode(97 + (parseInt(c, 16) % 26)),
  ).join('');
  const type = `e_e.dead_${suffix}`;
  const job = await db
    .from('jobs')
    .insert({
      type,
      idempotency_key: `${type}:1`,
      status: 'dead',
      attempts: 5,
      max_attempts: 5,
      last_error: 'SLACK_BOT_TOKEN rejected (synthetic test error)',
      finished_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  expect(job.error).toBeNull();

  const adminUser = await createMember(['admin'], 'datafield');
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, adminUser.email, '/jobs');
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto('/account');
  await page.getByRole('link', { name: 'Background jobs' }).click();
  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();

  const dead = page
    .getByRole('list', { name: 'Out of attempts' })
    .getByRole('listitem')
    .filter({ hasText: type });
  await expect(dead).toContainText('SLACK_BOT_TOKEN rejected (synthetic test error)');
  await expect(dead).toContainText('5 of 5 attempts');
  await expectNoA11yViolations(page);
  await dead.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('list', { name: 'Out of attempts' }).getByText(type)).toHaveCount(0);
  const after = await db
    .from('jobs')
    .select('status, attempts')
    .eq('id', job.data?.id ?? '')
    .single();
  expect(after.data).toEqual({ status: 'queued', attempts: 0 });
  const audit = await db
    .from('audit_log')
    .select('action')
    .eq('entity_id', job.data?.id ?? '');
  expect((audit.data ?? []).map((a) => a.action)).toContain('jobs.retried');
  // Leave nothing claimable behind for the worker.
  await db
    .from('jobs')
    .update({ status: 'dead' })
    .eq('id', job.data?.id ?? '');

  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const other = await (await browser.newContext()).newPage();
  await signInAs(other, reviewer.email);
  const res = await other.goto('/jobs');
  expect(res?.status()).toBe(404);
});
