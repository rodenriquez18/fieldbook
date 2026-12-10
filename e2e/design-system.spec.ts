import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { captureReviewScreenshots } from './support/screenshots';

// M2.4 design foundation: tokens, Plex fonts and base components render, pass axe, and are
// captured at 375/768/1280 for design review.
test('design system page renders with tokens and fonts, and is accessible', async ({
  page,
}, testInfo) => {
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();

  const fonts = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(fonts).toMatch(/IBM Plex Sans/i);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(247, 245, 240)'); // --paper

  // A failed experiment outcome uses the neutral info tone, never red.
  const failed = page.getByText('Failed', { exact: true });
  expect(await failed.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(52, 80, 107)'); // --info

  // Inputs: 48 px tall, 16 px text (no iOS zoom).
  const input = page.getByLabel('Mixing speed');
  const box = await input.evaluate(
    (el) => (el.parentElement as HTMLElement).getBoundingClientRect().height,
  );
  expect(box).toBeGreaterThanOrEqual(48);
  expect(await input.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');

  await expectNoA11yViolations(page);
  if (testInfo.project.name === 'desktop-chromium') {
    await captureReviewScreenshots(page, testInfo, 'design-system');
  }
});
