import { expect, test, type Browser, type Page } from '@playwright/test';
import { rebuildManifestSha256 } from '../apps/worker/src/jobs/release';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { drainJobs } from './support/jobs';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';
import { totp } from './support/totp';

/**
 * M12 Dataset Studio, through the screens. A real-type copy of Program 000 filled with test data
 * (only real programs can be released for training). The expert groups and locks the split; a use
 * the agreement doesn't permit is refused (QA-037); a training release is built with its automatic
 * checks, signed by the expert and the data rights reviewer, released to a buyer, and rebuilt from
 * its pinned input with identical checksums (QA-036). A later correction of a released run opens a
 * correction case listing the buyer; the release is recalled and the acknowledgement recorded (QA-035).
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

async function withTwoStep(browser: Browser, email: string, path: string): Promise<Page> {
  const page = await signedIn(browser, email, path);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto(path);
  return page;
}

test('split, uses, checks, sign-offs, release, rebuild, correction and recall', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({ real: true });
  const db = admin();
  must(
    await db
      .from('agreements')
      .update({ permitted_uses: ['ai_training', 'evaluation'] })
      .eq('id', program.agreementId)
      .select('id'),
    'uses',
  );
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const expert = await createMember(['expert_reviewer'], 'datafield');
  const designer = await createMember(['program_designer'], 'datafield');
  const adminUser = await createMember(['admin'], 'datafield');
  await db.from('expert_profiles').insert({
    user_id: expert.userId,
    qualifications: 'Synthetic expert for e2e tests',
    synthetic: true,
  });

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
  const op = await signedIn(browser, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  const sampleCode = `FB-${program.code}-R001-S01`;
  await expect(op.getByText(sampleCode)).toBeVisible();
  const revision = async () =>
    must(await db.from('runs').select('revision').eq('id', program.runId).single(), 'run').revision;
  for (const [person, fn] of [
    [reviewer, 'review_run'],
    [expert, 'expert_verify_run'],
  ] as const) {
    const api = await apiAs(person.email);
    const r = await api.rpc(fn, {
      p_run: program.runId,
      p_revision: await revision(),
      p_decision: 'verified',
      p_outcome: 'failed',
      p_note: '',
    });
    expect(r.error, fn).toBeNull();
  }

  // The expert sets the grouping level, assigns the sample and locks the split.
  const exp = await signedIn(browser, expert.email, `/programs/${program.programId}/dataset`);
  const split = exp.getByRole('region', { name: 'Training and held-out evaluation' });
  await split.getByLabel('Grouping level').selectOption('sample');
  await split
    .getByLabel('Why this level (from the research objective)')
    .fill('Each panel ages independently');
  await split.getByRole('button', { name: 'Save grouping level' }).click();
  await expect(split.getByText('Grouping: by sample')).toBeVisible({ timeout: 15_000 });
  await split.getByLabel(sampleCode).selectOption('training');
  await split.getByRole('button', { name: 'Save split' }).click();
  await expect(split.getByRole('status').first()).toBeVisible({ timeout: 15_000 });
  await split.getByRole('button', { name: 'Lock the split' }).click();
  await expect(split.getByText('Locked', { exact: true })).toBeVisible({ timeout: 15_000 });

  // QA-037: a use the agreement doesn't permit is refused; a permitted training release is built.
  const des = await signedIn(browser, designer.email, `/programs/${program.programId}/dataset`);
  const form = des.getByRole('region', { name: 'New release' });
  await form.getByLabel('Version').fill('1.0');
  await form.getByLabel('Buyer').fill('Lab A (test buyer)');
  await form.getByLabel('License', { exact: true }).fill('E2E-LICENSE-1');
  await form.getByLabel('Redistribution').check();
  await form.getByRole('button', { name: 'Build release' }).click();
  await expect(form.getByRole('alert').filter({ hasText: "don't permit this use" })).toBeVisible();
  await form.getByLabel('Redistribution').uncheck();
  await form.getByLabel('AI training').check();
  // Step 3, "Choose what goes in": the instrument series is left out of this release.
  await expect(form.getByLabel('Outcome dataset (always included)')).toBeDisabled();
  await form.getByLabel('Instrument series and attachments').uncheck();
  await form.getByRole('button', { name: 'Build release' }).click();
  await expect(des).toHaveURL(/\/releases\/[0-9a-f-]+$/, { timeout: 15_000 });
  const releaseId = des.url().split('/').at(-1) ?? '';
  await expect
    .poll(
      async () => {
        await drainJobs();
        return must(
          await db.from('dataset_releases').select('status').eq('id', releaseId).single(),
          'release',
        ).status;
      },
      { timeout: 90_000, intervals: [1000, 2000, 5000] },
    )
    .toBe('built');
  await des.reload();
  const checks = des.getByRole('region', { name: 'Automatic checks' });
  await expect(checks.getByText('Passed')).toHaveCount(5);
  const csv = await (await des.request.get(`/releases/${releaseId}/files/experiments.csv`)).text();
  const readme = await (await des.request.get(`/releases/${releaseId}/files/README.md`)).text();
  expect(readme).toContain('Left out of this release by choice: instrument series.');
  expect(
    (await des.request.get(`/releases/${releaseId}/files/instrument_series.csv`)).status(),
  ).toBe(404);
  expect(
    (await des.request.get(`/releases/${releaseId}/files/expert_annotations.csv`)).status(),
  ).toBe(200);
  expect(csv).toMatch(/^run,protocol_version,condition,manufacturer,/);
  for (const secret of [operator.email, owner.email, program.orgCode])
    expect(csv).not.toContain(secret);

  // Data rights review, before any sign-off: the reviewer (an admin with two-step sign-in) has a
  // confidential field replaced with codes; the release is rebuilt and the report says why.
  const adm = await withTwoStep(browser, adminUser.email, `/releases/${releaseId}`);
  const red = adm.getByRole('region', { name: 'Redactions (data rights review)' });
  await expect(red.getByText('No redactions.')).toBeVisible();
  await red.getByLabel('What to redact').selectOption('variable:coating_thickness');
  await red.getByLabel('Remove it, or replace it with codes').selectOption('code');
  await red
    .getByLabel('Why (shown in the quality report)')
    .fill("Film build is the manufacturer's know-how");
  await red.getByRole('button', { name: 'Redact and rebuild' }).click();
  await expect(red.getByText('coating_thickness', { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect
    .poll(
      async () => {
        await drainJobs();
        return must(
          await db.from('dataset_releases').select('status').eq('id', releaseId).single(),
          'release',
        ).status;
      },
      { timeout: 90_000, intervals: [1000, 2000, 5000] },
    )
    .toBe('built');
  const coded = await (
    await des.request.get(`/releases/${releaseId}/files/experiments.csv`)
  ).text();
  expect(coded).toContain('COATING_THICKNESS-1');
  const report = await (
    await des.request.get(`/releases/${releaseId}/files/quality_report.md`)
  ).text();
  expect(report).toContain(
    "| Field `coating_thickness` | replaced with codes | Film build is the manufacturer's know-how |",
  );
  await adm.reload();
  // Long field names in the redaction form must not widen the page on a phone.
  expect(await adm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(adm, testInfo, 'release-redactions');

  // Sign-offs: the expert, then the data rights reviewer (an admin with two-step sign-in).
  await exp.goto(`/releases/${releaseId}`);
  const sign = exp.getByRole('region', { name: 'Sign-offs' });
  await sign
    .getByLabel('Limitations and scope')
    .fill('One run at 25 °C; valid for that condition only');
  await sign.getByRole('button', { name: 'Give the scientific sign-off' }).click();
  await expect(sign.getByText('Signed')).toHaveCount(1, { timeout: 15_000 });
  await adm.reload();
  const sign2 = adm.getByRole('region', { name: 'Sign-offs' });
  await sign2
    .getByLabel('What was checked and any fields redacted')
    .fill('No formulations, suppliers or people; codes only');
  await sign2.getByRole('button', { name: 'Record the data rights review' }).click();
  await expect(sign2.getByText('Signed')).toHaveCount(2, { timeout: 15_000 });

  await des.reload();
  await des
    .getByRole('button', { name: /Release/ })
    .last()
    .click();
  await expect(des.getByText('Lab A (test buyer) · E2E-LICENSE-1')).toBeVisible({
    timeout: 15_000,
  });

  // QA-036: rebuild from the pinned input with the pinned generator.
  await des.getByRole('button', { name: 'Verify rebuild' }).click();
  await expect
    .poll(
      async () => {
        await drainJobs();
        return must(
          await db.from('dataset_releases').select('rebuild_matches').eq('id', releaseId).single(),
          'release',
        ).rebuild_matches;
      },
      { timeout: 60_000, intervals: [1000, 2000, 5000] },
    )
    .toBe(true);
  const recorded = must(
    await db.from('dataset_releases').select('manifest_sha256').eq('id', releaseId).single(),
    'sha',
  );
  expect(await rebuildManifestSha256(db, releaseId)).toBe(recorded.manifest_sha256);
  await des.reload();
  await expect(des.getByText(/the files and checksums match the manifest/)).toBeVisible();
  await expectNoA11yViolations(des);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(des, testInfo, 'm12-release');

  // QA-035: the factory corrects a released value; the case lists the buyer; the release is recalled.
  const opApi = await apiAs(operator.email);
  const m = must(
    await db
      .from('measurements')
      .select('id, variables!inner ( key )')
      .eq('run_id', program.runId)
      .eq('variables.key', 'coating_thickness')
      .is('superseded_by', null)
      .single(),
    'measurement',
  );
  const corrected = await opApi.rpc('correct_measurement', {
    p_measurement: m.id,
    p_entry: { value: 104 },
    p_reason: 'Gauge read 104 µm',
  });
  expect(corrected.error).toBeNull();
  await des.reload();
  const cases = des.getByRole('region', { name: 'Correction cases' });
  await expect(cases.getByText('R001: run changed from verified to pending_review')).toBeVisible();
  await cases.getByLabel('Decision').selectOption('recall');
  await cases
    .getByLabel('Impact assessment')
    .fill('Thickness changed after release; the buyer must stop using 1.0');
  await cases.getByRole('button', { name: 'Record the decision' }).click();
  await expect(
    cases.getByText('Notice to Lab A (test buyer) · acknowledgement awaited'),
  ).toBeVisible({ timeout: 15_000 });
  await cases
    .getByLabel('How Lab A (test buyer) acknowledged')
    .fill('Email from the buyer, Dec 14');
  await cases.getByRole('button', { name: 'Record acknowledgement' }).click();
  await expect(cases.getByText(/Notice to Lab A \(test buyer\) · acknowledged/)).toBeVisible({
    timeout: 15_000,
  });
  expect(
    must(await db.from('dataset_releases').select('status').eq('id', releaseId).single(), 'state')
      .status,
  ).toBe('recalled');
});
