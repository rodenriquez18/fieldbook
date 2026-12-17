import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * The same equipment at every site (Sam's process protocol: "a different mixer is a different
 * process"; ADR 0009): a step requires its Tenkara-approved mixer; the company owner can't commit
 * until the company's register holds that model; the designer sees the requirement and can set it on
 * a step. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a run on required equipment is committed only where the company has it', async ({
  browser,
}) => {
  const db = admin();
  const model = `65 L ${randomUUID().slice(0, 4)}`;
  const approved = must(
    await db
      .from('approved_equipment')
      .insert({ name: 'High-shear mixer', model })
      .select('id')
      .single(),
    'approved',
  );
  const program = await copyProgram000({
    runSteps: [
      {
        instruction: 'Wet mix in the high-shear mixer',
        approved_equipment_id: approved.id,
        equipment_required: true,
      },
    ],
  });
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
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

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, owner.email, `/runs/${program.runId}`);
  await page.getByRole('button', { name: 'Commit to run' }).click();
  await expect(page.getByRole('alert').first()).toContainText(
    `this program runs only on High-shear mixer ${model}`,
  );

  // The company registers its mixer and links it to the approved model.
  must(
    await db
      .from('equipment')
      .insert({
        organization_id: program.orgId,
        name: 'Mixer A',
        approved_equipment_id: approved.id,
      })
      .select('id'),
    'mixer',
  );
  await page.reload();
  await page.getByRole('button', { name: 'Commit to run' }).click();
  await expect(page.getByRole('button', { name: 'Commit to run' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Production', exact: true })).toBeVisible();

  // The designer sees the requirement and can set it on a step of a new version.
  const designer = await createMember(['program_designer'], 'datafield');
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}/design`);
  const recipe = des.getByRole('region', { name: 'Batch sheet: recipe and process steps' });
  await expect(recipe).toContainText(
    `Requires approved equipment at every site: High-shear mixer ${model}`,
  );
  await des.getByRole('button', { name: 'Start version 2' }).click();
  await recipe.getByLabel('Step', { exact: true }).fill('2');
  await recipe.getByLabel('Instruction').fill('Dry in the same mixer');
  await recipe
    .getByRole('combobox', { name: 'Approved equipment' })
    .selectOption({ label: `High-shear mixer ${model}` });
  await recipe.getByLabel('Only sites with this approved equipment can run the program').check();
  await recipe.getByRole('button', { name: 'Add step' }).click();
  await expect(recipe.getByText('Dry in the same mixer')).toBeVisible();
  await expect(
    recipe.getByText(`Requires approved equipment at every site: High-shear mixer ${model}`),
  ).toHaveCount(2);
});
