import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Photo location with consent (spec: Evidence capture, "Location is off by default; a program can
 * require it with the manufacturer's consent"). A designer requires it; the company owner consents
 * and withdraws on the company page; a supervisor can't; the capture screen asks only while both
 * hold. Storage, visibility and the missing-location flag are covered by pgTAP 320. SYNTHETIC data.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('a program requires photo location and the company owner consents and withdraws', async ({
  browser,
}) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const supervisor = await memberOf(program.orgId, program.orgCode, ['supervisor']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const wanted = async () => {
    const r = await (
      await apiAs(operator.email)
    ).rpc('run_location_wanted', {
      p_run: program.runId,
    });
    return r.data;
  };

  const des = await (await browser.newContext()).newPage();
  await signInAs(des, designer.email, `/programs/${program.programId}`);
  const section = des.getByRole('region', { name: 'Photo location' });
  await expect(section.getByTestId('location-state')).toHaveText('Not recorded');
  await section.getByLabel("Require photo location (with each manufacturer's consent)").check();
  await section.getByRole('button', { name: 'Save location setting' }).click();
  await expect(section.getByTestId('location-state')).toHaveText(
    'Required: recorded for manufacturers who consented',
  );
  expect(await wanted()).toBe(false);

  const sup = await (await browser.newContext()).newPage();
  await signInAs(sup, supervisor.email, '/company');
  const supSection = sup.getByRole('region', { name: 'Photo location' });
  await expect(
    supSection.getByText('Only the company owner can give or withdraw consent.'),
  ).toBeVisible();

  const own = await (await browser.newContext()).newPage();
  await signInAs(own, owner.email, '/company');
  const ownSection = own.getByRole('region', { name: 'Photo location' });
  await expect(ownSection.getByText('No consent')).toBeVisible();
  await ownSection.getByRole('button', { name: 'Allow photo location' }).click();
  await expect(ownSection.getByText('Consent given')).toBeVisible();
  await expect.poll(wanted).toBe(true);
  const assignment = await admin()
    .from('assignments')
    .select('location_consent_by')
    .eq('program_id', program.programId)
    .single();
  expect(assignment.data?.location_consent_by).toBe(owner.userId);

  await ownSection.getByRole('button', { name: 'Withdraw consent' }).click();
  await expect(ownSection.getByText('No consent')).toBeVisible();
  await expect.poll(wanted).toBe(false);
});
