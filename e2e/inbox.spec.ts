import { expect, test } from '@playwright/test';
import { apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Notifications for manufacturers (decision 0006): a new order and a new task appear on the
 * operator's Home with links; "Mark all as read" clears them for that person only. SYNTHETIC data.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('new orders and tasks reach the manufacturer inbox', async ({ browser }) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const added = await (
    await apiAs(designer.email)
  ).rpc('add_checklist_item', {
    p_assignment: (
      await (
        await apiAs(owner.email)
      )
        .from('assignments')
        .select('id')
        .eq('program_id', program.programId)
        .single()
    ).data?.id,
    p_run: null,
    p_sample: null,
    p_title: 'Send the coating safety data sheet',
    p_instructions: '',
    p_due_date: null,
    p_requires_proof: false,
  });
  expect(added.error).toBeNull();

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, '/today');
  const inbox = page.getByRole('region', { name: /new notification/ });
  await expect(inbox.getByRole('heading')).toHaveText('2 new notifications');
  await expect(
    inbox.getByRole('link', { name: /New task: Send the coating safety data sheet/ }),
  ).toBeVisible();
  await expect(inbox.getByRole('link', { name: /New order from Tenkara/ })).toHaveAttribute(
    'href',
    `/agreements/${program.agreementId}`,
  );

  await inbox.getByRole('link', { name: 'All notifications' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
  await page.goto('/today');
  await expect(page.getByRole('region', { name: /new notification/ })).toHaveCount(0);

  // Read state is per person: the owner still sees both.
  const own = await (await browser.newContext()).newPage();
  await signInAs(own, owner.email, '/today');
  await expect(own.getByRole('heading', { name: '2 new notifications' })).toBeVisible();
});
