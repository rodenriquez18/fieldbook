import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Timed steps and judgment calls (Sam's process protocol; ADR 0009): the operator taps Start and
 * Finish on a timed step, records the hand-squeeze call at its own step (done or not, what they felt,
 * how sure on 1 to 5), and can't log production until those steps are recorded; the production log
 * no longer asks for values already given at a step. The reviewer sees the steps on the server's
 * clock. The designer sees the judgment role and a step's fields. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('timed steps and a judgment call, then production and review', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000({
    extraVariables: [
      {
        key: 'squeeze_done',
        name: 'Wet mix done (hand squeeze)',
        role: 'judgment',
        data_type: 'boolean',
        stage: 'production',
        sort_order: 20,
      },
      {
        key: 'squeeze_felt',
        name: 'What you saw and felt',
        role: 'judgment',
        data_type: 'text',
        stage: 'production',
        sort_order: 21,
      },
      {
        key: 'squeeze_sure',
        name: 'How sure are you',
        role: 'judgment',
        data_type: 'integer',
        unit: 'rating 1-5',
        stage: 'production',
        expected_min: 1,
        expected_max: 5,
        hard_min: 1,
        hard_max: 5,
        sort_order: 22,
      },
    ],
    runSteps: [
      {
        instruction: 'Load the powders and dry mix',
        title: 'Dry mix',
        timed: true,
        planned_seconds: 120,
      },
      {
        instruction: 'Squeeze a handful and call it',
        title: 'Hand squeeze call',
        variable_keys: ['cure_temperature', 'squeeze_done', 'squeeze_felt', 'squeeze_sure'],
      },
      { instruction: 'Clean the bowl' },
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
  await expect(page.getByRole('heading', { name: 'Steps' })).toBeVisible();
  await expect(page.getByText('Record 2 steps above before logging production.')).toBeVisible();
  // The step's field isn't asked again in the production log.
  await expect(page.getByLabel('Actual Cure temperature')).toHaveCount(0);

  // Production is refused until the steps are recorded.
  await page.getByLabel('Actual Humidity exposure').fill('90');
  await page.getByLabel('Actual Coating thickness').fill('100');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByRole('alert').first()).toContainText(
    'record these steps first: step 1 (Dry mix), step 2 (Hand squeeze call)',
  );

  // Step 1: timed.
  const dry = page.getByTestId('step-1');
  await expect(dry).toContainText('Planned: 2 min');
  await expect(dry).toContainText('Next step');
  await dry.getByRole('button', { name: 'Save step 1. Dry mix' }).click();
  await expect(dry.getByRole('alert')).toContainText('Tap Start when the step begins');
  await dry.getByRole('button', { name: 'Start' }).click();
  await expect(dry.getByTestId('step-timer')).toContainText('/ 2 min');
  await dry.getByRole('button', { name: 'Finish' }).click();
  await dry.getByLabel('Note for 1. Dry mix (optional)').fill('Small lumps at the start');
  await dry.getByRole('button', { name: 'Save step 1. Dry mix' }).click();
  await expect(dry.getByRole('status')).toContainText('Done:');
  await expect(dry).toContainText('Small lumps at the start');

  // Step 2: the judgment call, recorded at its moment.
  const call = page.getByTestId('step-2');
  await expect(call).toContainText('Next step');
  await call.getByRole('button', { name: 'Save step 2. Hand squeeze call' }).click();
  await expect(call.getByText('This is required.').first()).toBeVisible();
  await call.getByLabel('Cure temperature').fill('25');
  await call.getByRole('radio', { name: 'No' }).check();
  await call.getByLabel('What you saw and felt').fill('Still crumbly, falls apart when opened');
  await call.getByLabel('How sure are you').fill('4');
  await call.getByRole('button', { name: 'Save step 2. Hand squeeze call' }).click();
  await expect(call.getByRole('status')).toContainText('Recorded at');
  // Step 3 is a plain instruction: nothing to record.
  await expect(page.getByTestId('step-3').getByRole('button')).toHaveCount(0);
  await expect(page.getByText(/before logging production/)).toHaveCount(0);

  // Production now goes through, without asking for the step's values again.
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect(page.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();
  // A yes/no call reads as words, not true/false.
  await expect(page.getByText('Actual No')).toBeVisible();
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'run-steps-operator');

  const values = must(
    await db
      .from('measurements')
      .select(
        'value_boolean, value_number, value_text, step_record_id, recorded_at, variables ( key )',
      )
      .eq('run_id', program.runId),
    'measurements',
  );
  const byKey = new Map(
    values.map((m) => [(m.variables as unknown as { key: string } | null)?.key, m]),
  );
  expect(byKey.get('squeeze_done')?.value_boolean).toBe(false);
  expect(byKey.get('squeeze_sure')?.value_number).toBe(4);
  expect(byKey.get('squeeze_done')?.step_record_id).toBeTruthy();
  expect(byKey.get('squeeze_done')?.recorded_at).toBeTruthy();
  expect(byKey.get('coating_thickness')?.step_record_id).toBeNull();

  // The reviewer sees the steps on the server's clock.
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  const timeline = rev.getByRole('region', { name: 'Steps as recorded' });
  await expect(timeline).toContainText('1. Dry mix');
  await expect(timeline).toContainText('planned 2 min');
  await expect(timeline).toContainText('2. Hand squeeze call');
  await expect(timeline).toContainText('In step');
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(rev, testInfo, 'run-steps-review');

  // The designer sees the judgment role and the step's fields.
  const designer = await createMember(['program_designer'], 'datafield');
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}/design`);
  const recipe = des.getByRole('region', { name: 'Batch sheet: recipe and process steps' });
  await expect(recipe).toContainText('Hand squeeze call');
  await expect(recipe).toContainText(
    'Records: Cure temperature, Wet mix done (hand squeeze), What you saw and felt, How sure are you',
  );
  await expect(recipe).toContainText('Timed · planned 2 min');
  await expect(
    des.getByRole('cell', { name: 'Judgment (the operator’s call)' }).first(),
  ).toBeVisible();
});
