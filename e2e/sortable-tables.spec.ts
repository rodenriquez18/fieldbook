import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { copyProgram000 } from './support/program';

/**
 * Sortable tables on desktop (spec: Responsive behaviour, "Full tables: sticky header,
 * right-aligned numbers, monospaced IDs, sortable"). Clicking a header sorts by it, a second click
 * reverses it, the order is announced with aria-sort and kept in the URL. Phones keep record rows.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

test('the program run table sorts from its header', async ({ page, isMobile }) => {
  const program = await copyProgram000();
  const designer = await createMember(['program_designer'], 'datafield');
  await signInAs(page, designer.email, `/programs/${program.programId}`);
  if (isMobile) {
    await expect(page.getByRole('table', { name: 'Runs' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'R001' })).toBeVisible();
    return;
  }
  const table = page.getByRole('table', { name: 'Runs' });
  const runHeader = table.getByRole('columnheader', { name: 'Run' });
  await expect(runHeader).toHaveAttribute('aria-sort', 'ascending');
  await table.getByRole('link', { name: 'Condition' }).click();
  await expect(page).toHaveURL(/[?&]sort=condition$/);
  await expect(table.getByRole('columnheader', { name: 'Condition' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(runHeader).toHaveAttribute('aria-sort', 'none');
  await table.getByRole('link', { name: 'Condition' }).click();
  await expect(page).toHaveURL(/[?&]sort=-condition$/);
  await expect(table.getByRole('columnheader', { name: 'Condition' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(table.getByRole('link', { name: 'R001' })).toBeVisible();
  // An unknown sort key falls back to the default order.
  await page.goto(`/programs/${program.programId}?sort=secret_column`);
  await expect(page.getByRole('columnheader', { name: 'Run' })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
});
