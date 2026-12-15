import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf, type SliceProgram } from './support/program';

/**
 * Review and schedule actions (spec: Review and verification; EC-19). A designer marks a deviation
 * protocol-breaking, so the run is Invalid for its design. A reviewer asks for a correction with an
 * instruction on one field, which the operator sees next to that field's name. The company owner
 * extends one observation's window with a note; an operator can't. SYNTHETIC data only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

/** A committed run with production logged through the API, as the operator. */
async function produced(values: Record<string, { value: number | string; note?: string }>) {
  const program: SliceProgram = await copyProgram000();
  const db = admin();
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
  const opApi = await apiAs(operator.email);
  const run = must(
    await db.from('runs').select('protocol_version_id').eq('id', program.runId).single(),
    'run',
  );
  await opApi.rpc('acknowledge_guidelines', { p_version: run.protocol_version_id });
  const logged = await opApi.rpc('log_production', {
    p_run: program.runId,
    p_request_id: crypto.randomUUID(),
    p_produced_at: new Date().toISOString(),
    p_values: values,
  });
  expect(logged.error).toBeNull();
  return { program, owner, operator };
}

const steel = { value: 'Steel panel, 100 × 150 mm' };

test('protocol-breaking deviation, field-level correction, extended window', async ({
  browser,
}) => {
  const db = admin();
  const designer = await createMember(['program_designer'], 'datafield');
  const reviewer = await createMember(['data_reviewer'], 'datafield');

  // A: cured at 40 °C instead of 25 °C, explained; the designer marks it protocol-breaking.
  const a = await produced({
    cure_temperature: { value: 40, note: 'Oven thermostat fault' },
    humidity_exposure: { value: 90 },
    coating_thickness: { value: 100 },
    substrate: steel,
  });
  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/review/${a.program.runId}`);
  const deviations = des.getByRole('region', { name: 'Deviations' });
  await expect(deviations).toContainText('Cure temperature: 40 °C (target 25 ± 2)');
  await expect(deviations).toContainText('Oven thermostat fault');
  await deviations.getByText('Mark protocol-breaking', { exact: true }).first().click();
  await deviations
    .getByLabel('Why it breaks the protocol')
    .fill('Cured at 40 °C: a different process');
  await deviations.getByRole('button', { name: 'Mark protocol-breaking' }).click();
  await expect(deviations.getByText('Protocol-breaking', { exact: true })).toBeVisible();
  const runA = must(
    await db.from('runs').select('quality_status').eq('id', a.program.runId).single(),
    'run A',
  );
  expect(runA.quality_status).toBe('invalid');
  await expectNoA11yViolations(des);

  // B: a reviewer asks for a correction with an instruction on the thickness.
  const b = await produced({
    cure_temperature: { value: 25.4 },
    humidity_exposure: { value: 90.2 },
    coating_thickness: { value: 105 },
    substrate: steel,
  });
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${b.program.runId}`);
  await rev.getByLabel('Needs correction').check();
  await rev.getByText('Add instructions for specific fields (optional)').click();
  await rev
    .getByLabel('Instruction for Coating thickness (production)')
    .fill('Confirm with a second gauge reading');
  await rev.getByRole('button', { name: 'Submit data review' }).click();
  await expect
    .poll(
      async () =>
        (await db.from('runs').select('quality_status').eq('id', b.program.runId).single()).data
          ?.quality_status,
    )
    .toBe('needs_correction');

  const op = await (await browser.newContext()).newPage();
  await signInAs(op, b.operator.email, `/runs/${b.program.runId}`);
  const asked = op.getByRole('region', { name: 'Datafield asks for corrections' });
  await expect(asked).toContainText(
    'Coating thickness (production): Confirm with a second gauge reading',
  );
  await expectNoA11yViolations(op);

  // EC-19: the operator can't extend a window; the company owner can, once, with a note.
  const sample = must(
    await db.from('samples').select('id').eq('run_id', b.program.runId).single(),
    'sample',
  );
  await op.goto(`/samples/${sample.id}`);
  await expect(op.getByText('Extend the day 0 window')).toHaveCount(0);
  const own = await (await browser.newContext()).newPage();
  await signInAs(own, b.owner.email, `/samples/${sample.id}`);
  await own.getByText('Extend the day 7 window').click();
  await own.getByLabel('Extra days for day 7 (1 to 7)').fill('2');
  await own
    .getByLabel('Why day 7 needs more time (for example a public holiday)')
    .fill('Public holiday on Monday');
  await own.getByRole('button', { name: 'Extend window' }).click();
  await expect(own.getByText('Window extended: Public holiday on Monday')).toBeVisible();
  await expect(own.getByText('Extend the day 7 window')).toHaveCount(0);
  await expectNoA11yViolations(own);
});
