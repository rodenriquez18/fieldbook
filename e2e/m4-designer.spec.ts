import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M4 experiment designer, through the screens: a designer builds a real program (every step),
 * the design warns that sites are confounded with treatment (QA-033), publishing is blocked until
 * each warning has a reason and an expert has approved this exact version (QA-031), publishing
 * locks it and edits start version 2 (QA-004). Manufacturers never read confidential data through
 * the API (QA-002), and a locked prediction can't be edited (QA-038). Synthetic names only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

function details(page: Page, summary: string): Locator {
  return page.locator('details').filter({ has: page.locator('summary', { hasText: summary }) });
}

async function openDetails(d: Locator) {
  if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open)))
    await d.locator('summary').click();
}

async function addVariable(
  page: Page,
  fields: Record<string, string>,
  selects: Record<string, string>,
  multi?: { label: string; values: string[] },
) {
  const d = details(page, 'Add a variable').last();
  await openDetails(d);
  for (const [label, value] of Object.entries(fields))
    await d.getByLabel(label, { exact: true }).fill(value);
  for (const [label, value] of Object.entries(selects))
    await d.getByLabel(label, { exact: true }).selectOption(value);
  if (multi) await d.getByLabel(multi.label).selectOption(multi.values);
  await d.getByRole('button', { name: 'Add a variable' }).click();
  await expect(page.getByRole('cell', { name: new RegExp(`^${fields.Name}`) })).toBeVisible();
}

test('a designer builds, an expert approves, and the design is published and versioned', async ({
  page,
  browser,
}, testInfo) => {
  const designer = await createMember(['program_designer'], 'datafield');
  const expert = await createMember(['expert_reviewer'], 'datafield');
  const siteA = await createMember(['operator']);
  const siteB = await createMember(['company_owner']);
  const db = admin();
  const programName = `E2E synthetic-named coating design ${Date.now().toString(36)}`;
  await db.from('expert_profiles').insert({
    user_id: expert.userId,
    qualifications: 'Synthetic expert for e2e tests',
    synthetic: true,
  });

  // Step 0: a new real program.
  await signInAs(page, designer.email, '/programs');
  await page.getByLabel('Program name').fill(programName);
  await page.getByLabel('Program type').selectOption('real');
  await page.getByRole('button', { name: 'Create program' }).click();
  await expect(page).toHaveURL(/\/programs\/[0-9a-f-]+\/design$/);
  const programId = page.url().split('/').at(-2) ?? '';
  await expect(page.getByText('Version 1: draft')).toBeVisible();

  // Step 1: confidential objective.
  await page
    .getByLabel('Research question')
    .fill('SECRET e2e question: does humidity cause blistering?');
  await page
    .locator('form', { has: page.getByLabel('Research question') })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(
    page.locator('form', { has: page.getByLabel('Research question') }).getByRole('status'),
  ).toBeVisible();

  // Step 2: a model prediction, then locked.
  const pred = details(page, 'Add a model prediction');
  await openDetails(pred);
  await pred.getByLabel('Provider').fill('synthetic');
  await pred.getByLabel('Exact model identifier').fill('synthetic-e2e-model');
  await pred.getByLabel('Exact prompt').fill('Will it blister?');
  await pred.getByLabel('Prediction per condition (JSON)').fill('{"C1": {"blisters": false}}');
  await pred.getByLabel('Evaluation rubric version').fill('demo-1');
  await pred.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Lock prediction' }).click();
  await expect(page.getByText(/^Locked .* SHA-256/)).toBeVisible();

  // Step 3: variables of several field types, with units and alternatives.
  await addVariable(
    page,
    {
      Key: 'cure_temp',
      Name: 'Cure temperature',
      'Levels (independent)': '25, 60',
      'Tolerance ±': '2',
    },
    { Role: 'independent', 'Field type': 'number', 'Recorded at': 'production', Unit: '°C' },
    { label: 'Allowed alternative units', values: ['°F'] },
  );
  await addVariable(
    page,
    {
      Key: 'humidity',
      Name: 'Humidity exposure',
      'Levels (independent)': '50, 90',
      'Tolerance ±': '5',
    },
    { Role: 'independent', 'Field type': 'number', 'Recorded at': 'setup', Unit: '% RH' },
  );
  await addVariable(
    page,
    {
      Key: 'formulation',
      Name: 'Formulation',
      'Table columns': 'ingredient | Ingredient | text\npct | % | number',
      'Column that must total': 'pct',
      Total: '100',
    },
    { Role: 'controlled', 'Field type': 'table', 'Recorded at': 'production' },
  );
  await addVariable(
    page,
    { Key: 'blisters', Name: 'Blistering' },
    { Role: 'dependent', 'Field type': 'boolean', 'Recorded at': 'observation' },
  );

  // Step 4: full factorial, then each condition at only one of two manufacturers (QA-033).
  await page.getByLabel('Replicates').fill('2');
  await page.getByRole('button', { name: 'Generate conditions' }).click();
  await expect(page.getByText('Control (defined by the designer)')).toBeVisible();
  // A subset: the designer drops the control for this pilot, and randomises the run order.
  await page.getByRole('button', { name: 'Remove Control' }).click();
  await expect(page.getByText('Control (defined by the designer)')).toHaveCount(0);
  await page.getByLabel('Randomise run order').check();
  await page
    .getByRole('region', { name: 'Run order' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(
    page.getByText('Runs are numbered in random order when this version is published.'),
  ).toBeVisible();
  for (const [code, org] of [
    ['C1', siteA],
    ['C2', siteA],
    ['C3', siteB],
    ['C4', siteB],
  ] as const) {
    const form = page.locator('form', {
      has: page.getByLabel(`Runs of ${code} at ${org.organizationCode}`),
    });
    await form.getByLabel(`Runs of ${code} at ${org.organizationCode}`).fill('2');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByRole('status')).toBeVisible();
  }

  // Steps 5 and 6: sampling plan and schedule.
  await page.getByLabel('Group name').fill('Panel');
  await page.getByRole('button', { name: 'Add a sample group' }).click();
  await expect(page.getByText(/^Panel · 1 per run/)).toBeVisible();
  await page.getByLabel('When (after production)').fill('0');
  await page.getByRole('button', { name: 'Add an observation' }).click();
  await expect(page.getByText(/Every sample kind · Day 0 · window/)).toBeVisible();

  // Step 8: QA-033 warning shown; publishing blocked until acknowledged.
  await expect(page.getByText('Site confounded with treatment')).toBeVisible();
  await expectNoA11yViolations(page);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'm4-designer');
  // Fieldbook's suggestion: every condition at both sites, 1 run each (2 replicates).
  await page.getByRole('button', { name: 'Suggest a balanced allocation' }).click();
  await expect(page.getByText('Site confounded with treatment')).toHaveCount(0);
  for (const code of ['C1', 'C2', 'C3', 'C4'])
    for (const org of [siteA, siteB])
      await expect(page.getByLabel(`Runs of ${code} at ${org.organizationCode}`)).toHaveValue('1');
  await page.getByRole('button', { name: 'Publish version 1' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'acknowledge every design warning' }),
  ).toBeVisible();
  while ((await page.getByRole('button', { name: 'Acknowledge' }).count()) > 0) {
    const before = await page.getByRole('button', { name: 'Acknowledge' }).count();
    const form = page
      .locator('form', { has: page.getByRole('button', { name: 'Acknowledge' }) })
      .first();
    await form.getByLabel('Reason').fill('Pilot capacity; balanced in the next phase');
    await form.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(page.getByRole('button', { name: 'Acknowledge' })).toHaveCount(before - 1);
  }
  // QA-031: still blocked without an expert's approval.
  await page.getByRole('button', { name: 'Publish version 1' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'needs expert approval' })).toBeVisible();

  // The preview shows the operator's form, with the table and the alternative unit.
  await page.goto(`/programs/${programId}/preview`);
  await expect(page.getByRole('button', { name: 'Add a row' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Unit' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview: not submitted' })).toBeDisabled();

  // The expert reviews the exact version, sees the warnings with reasons, and approves.
  const ctx = await browser.newContext();
  const ex = await ctx.newPage();
  await signInAs(ex, expert.email, '/approvals');
  await ex.getByRole('link', { name: new RegExp(programName) }).click();
  await expect(
    ex.getByText('Acknowledged: Pilot capacity; balanced in the next phase').first(),
  ).toBeVisible();
  await expect(ex.getByText('SECRET e2e question')).toBeVisible();
  await ex
    .getByLabel('What you approve')
    .fill('Variables, levels, schedule, acceptance and safety');
  await ex.getByLabel('Limitations').fill('Two replicates only');
  await expectNoA11yViolations(ex);
  await ex.getByRole('button', { name: 'Approve version 1' }).click();
  await expect(ex.getByText(/You approved this version/)).toBeVisible();

  // Published and locked; edits start version 2 (QA-004).
  await page.goto(`/programs/${programId}/design`);
  await page.getByRole('button', { name: 'Publish version 1' }).click();
  await expect(page.getByText('Version 1: published and locked')).toBeVisible();
  // Publishing created the planned runs: 4 conditions x 2 replicates, numbered R001-R008.
  const planned = await db
    .from('runs')
    .select('run_number, stage, design_conditions ( code )')
    .eq('program_id', programId)
    .order('run_number');
  expect((planned.data ?? []).map((r) => r.run_number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect((planned.data ?? []).every((r) => r.stage === 'planned')).toBe(true);
  const perCondition = new Map<string, number>();
  for (const r of planned.data ?? []) {
    const code = (r.design_conditions as unknown as { code: string } | null)?.code ?? '';
    perCondition.set(code, (perCondition.get(code) ?? 0) + 1);
  }
  expect(Object.fromEntries(perCondition)).toEqual({ C1: 2, C2: 2, C3: 2, C4: 2 });
  await expect(page.getByRole('button', { name: 'Add a variable' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start version 2' }).click();
  await expect(page.getByText('Version 2: draft')).toBeVisible();
  await expect(page.getByText(/v1 published and locked/)).toBeVisible();
  const v1 = await db
    .from('protocol_versions')
    .select('status')
    .eq('program_id', programId)
    .eq('version', 1)
    .single();
  expect(v1.data?.status).toBe('published');

  // QA-002: a manufacturer gets no confidential objective or prediction through the API.
  const mfr = await apiAs(siteA.email);
  expect((await mfr.from('program_confidential').select('*')).data).toEqual([]);
  expect((await mfr.from('model_predictions').select('*')).data).toEqual([]);

  // QA-038: the locked prediction can't be edited, even by its designer through the API.
  const des = await apiAs(designer.email);
  const p = await db.from('model_predictions').select('id').eq('program_id', programId).single();
  const edit = await des
    .from('model_predictions')
    .update({ response: 'rewritten' })
    .eq('id', p.data?.id ?? '');
  expect(edit.error?.message).toMatch(/locked/);
});
