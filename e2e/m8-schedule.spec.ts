import { expect, test, type Browser } from '@playwright/test';
import { scheduleTick } from '../apps/worker/src/jobs/schedule';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M8 observations and scheduling, through the screens (synthetic Program 000 copy). Eight days
 * after production (simulated), the worker's schedule sweep marks day 0 Missed (QA-014); day 7 is
 * still open and valid; a late check is recorded as an unscheduled observation and day 0 stays
 * Missed (QA-034); the progress checklist shows it all, for the factory and for Datafield.
 * QA-013 (daylight saving, time zones) is tested in the database (130-schedule).
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function signedIn(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  return page;
}

test('missed check-in, later ones valid, unscheduled check, progress checklist', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const designer = await createMember(['program_designer'], 'datafield');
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

  // Production, then the sample is labelled.
  const op = await signedIn(browser, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  const code = `FB-${program.code}-R001-S01`;
  await expect(op.getByText(code)).toBeVisible();

  // Eight days pass (synthetic programs only); the worker's schedule tick runs.
  const designerApi = await apiAs(designer.email);
  const simulated = await designerApi.rpc('simulate_days_passing', {
    p_run: program.runId,
    p_days: 8,
  });
  expect(simulated.error).toBeNull();
  const tick = await scheduleTick(db, {});
  expect(tick.missed).toBeGreaterThanOrEqual(1);

  // QA-014: day 0 is Missed; day 7 is open.
  await op.goto('/scan');
  await op.getByLabel('Or type the sample ID').fill(code);
  await op.getByRole('button', { name: 'Open sample' }).click();
  await expect(op.getByRole('heading', { name: 'Day 7 observation' })).toBeVisible();
  const schedule = op.getByRole('region', { name: 'Observation schedule' });
  await expect(schedule.getByRole('listitem').filter({ hasText: 'Day 0' })).toContainText('Missed');
  await expect(schedule.getByRole('listitem').filter({ hasText: 'Day 7' })).toContainText('Due');

  // QA-034: a late check is recorded as unscheduled; day 0 stays Missed.
  const unscheduled = op.getByRole('region', { name: 'Record an unscheduled check' });
  await unscheduled.getByRole('button', { name: 'Record an unscheduled check' }).click();
  await unscheduled.getByLabel('Gloss change').fill('2');
  await unscheduled.getByRole('button', { name: 'Submit observation' }).click();
  await expect(
    unscheduled.getByRole('status').filter({ hasText: 'It is safe to leave this screen.' }),
  ).toBeVisible({ timeout: 30_000 });
  await expectNoA11yViolations(op);
  await op.reload();
  await expect(schedule.getByRole('listitem').filter({ hasText: 'Unscheduled' })).toContainText(
    'Received',
  );
  await expect(schedule.getByRole('listitem').filter({ hasText: 'Day 0' })).toContainText('Missed');
  const obs = must(
    await db
      .from('observations')
      .select('kind, status, day_offset')
      .eq('run_id', program.runId)
      .order('day_offset', { nullsFirst: true }),
    'observations',
  );
  expect(obs.map((o) => [o.kind, o.status, o.day_offset])).toEqual([
    ['unscheduled', 'submitted', null],
    ['scheduled', 'missed', 0],
    ['scheduled', 'scheduled', 7],
    ['scheduled', 'scheduled', 14],
    ['scheduled', 'scheduled', 30],
  ]);

  // The factory's run checklist.
  await op.goto(`/runs/${program.runId}`);
  const progress = op.getByRole('region', { name: 'Progress' });
  await expect(progress.getByText('Check-ins done: 0 of 4')).toBeVisible();
  await expect(progress.getByText('Missed: 1')).toBeVisible();

  // Datafield's program checklist, across manufacturers.
  const des = await signedIn(browser, designer.email, `/programs/${program.programId}/progress`);
  await expect(
    des.getByRole('heading', { level: 1, name: `Progress for ${program.code}` }),
  ).toBeVisible();
  await expect(des.getByText('Missed: 1').first()).toBeVisible();
  await expect(des.getByText('Due today: 1').first()).toBeVisible();
  // Assignment-level items: the agreement is signed; the run isn't verified yet; synthetic: no payment.
  const items = des.getByRole('list', { name: `Checklist for ${program.orgCode}` });
  await expect(items).toContainText('Agreement signed: done');
  await expect(items).toContainText('All runs verified: missing');
  await expect(items).toContainText('Payment released: not applicable');
  await expectNoA11yViolations(des);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(des, testInfo, 'm8-progress');
});
