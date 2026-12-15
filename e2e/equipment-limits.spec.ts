import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Equipment limits checked against run targets (decision 0006): the run's first step runs on an
 * approved oven; the company's oven has a 20 °C limit on cure temperature and a 10 kg batch limit;
 * the run's condition targets 25 °C and its recipe totals 11 kg. The operator is warned on the run
 * and on the batch sheet. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a run warns where its targets are outside its machine limits', async ({ browser }) => {
  const db = admin();
  const approved = must(
    await db
      .from('approved_equipment')
      .insert({ name: `Convection oven ${randomUUID().slice(0, 4)}`, model: 'CO-1' })
      .select('id')
      .single(),
    'approved',
  );
  const program = await copyProgram000({
    recipe: {
      ingredients: [
        { key: 'resin', name: 'Resin', unit: 'kg', quantity: 6 },
        { key: 'filler', name: 'Filler', unit: 'kg', quantity: 5 },
      ],
      steps: ['Cure in the oven'],
      stepEquipmentId: approved.id,
    },
  });
  const oven = must(
    await db
      .from('equipment')
      .insert({
        organization_id: program.orgId,
        name: 'Oven A',
        approved_equipment_id: approved.id,
      })
      .select('id')
      .single(),
    'oven',
  );
  must(
    await db
      .from('equipment_constraints')
      .insert([
        { equipment_id: oven.id, parameter: 'Cure temperature', unit: '°C', max_value: 20 },
        { equipment_id: oven.id, parameter: 'Batch size', unit: 'kg', max_value: 10 },
      ])
      .select('id'),
    'limits',
  );
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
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
  const warnings = page.getByRole('region', { name: 'Check the machine limits' });
  await expect(warnings).toContainText(
    'Oven A: the Cure temperature target of 25 °C is above its limit of 20 °C.',
  );
  await expect(warnings).toContainText(
    'Oven A: the Batch size target of 11 kg is above its limit of 10 kg.',
  );
  await page.goto(`/runs/${program.runId}/batch-sheet`);
  await expect(page.getByRole('region', { name: 'Check the machine limits' })).toBeVisible();
});
