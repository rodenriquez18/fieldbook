import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './support/a11y';
import { createMember, signInAs } from './support/auth';
import { captureReviewScreenshots } from './support/screenshots';

// M2.5 app shell (design.md section 3): bottom tabs on phones, collapsible rail on tablets,
// sidebar on desktop; labelled navigation; offline banner; no app-wide synthetic banner; installable manifest.

const LABELS = ['Home', 'Tasks', 'Samples', 'Account'];

test.beforeEach(async ({ page }) => {
  const member = await createMember(['operator']);
  await signInAs(page, member.email);
});

test('navigation matches the device and every item has a text label', async ({
  page,
}, testInfo) => {
  await page.goto('/today');
  const width = page.viewportSize()?.width ?? 0;
  const navs = page.getByRole('navigation', { name: 'Main' });
  await expect(navs.filter({ visible: true })).toHaveCount(1);
  const visibleNav = navs.filter({ visible: true });

  if (width < 768) {
    // Phone: fixed bottom tab bar, every tab at least 44 px tall.
    const box = await visibleNav.boundingBox();
    expect(box && box.y + box.height).toBeGreaterThanOrEqual(
      (page.viewportSize()?.height ?? 0) - 1,
    );
    for (const label of LABELS) {
      const link = visibleNav.getByRole('link', { name: label });
      await expect(link).toBeVisible();
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  } else if (width < 1280) {
    // Tablet: rail collapses to icons; labels stay available to assistive tech.
    await expect(visibleNav.getByRole('link', { name: 'Tasks' })).toBeVisible();
    await visibleNav.getByRole('button', { name: 'Collapse menu' }).click();
    await expect(visibleNav.getByRole('button', { name: 'Expand menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(visibleNav.getByRole('link', { name: 'Tasks' })).toBeVisible();
  } else {
    // Desktop: 240 px sidebar.
    expect(Math.round((await visibleNav.boundingBox())?.width ?? 0)).toBe(240);
  }

  await visibleNav.getByRole('link', { name: 'Samples' }).click();
  await expect(page).toHaveURL(/\/samples$/);
  await expect(visibleNav.getByRole('link', { name: 'Samples' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Samples' })).toBeVisible();

  await expectNoA11yViolations(page);
  if (testInfo.project.name === 'desktop-chromium') {
    await page.goto('/today');
    await captureReviewScreenshots(page, testInfo, 'today');
  }
});

// Rod, Dec 11: no app-wide banner. Synthetic marking lives on synthetic records and screens
// (Program 000, from M3), as design.md asks.
test('does not show an app-wide synthetic banner', async ({ page }) => {
  await page.goto('/today');
  await expect(page.getByText('Synthetic demo: no real data, no real money')).toHaveCount(0);
});

test('shows a persistent offline banner while offline', async ({ page, context }) => {
  await page.goto('/today');
  const banner = page.getByText('Offline: your work is saved on this device');
  await expect(banner).toBeHidden();
  await context.setOffline(true);
  await expect(banner).toBeVisible();
  await context.setOffline(false);
  await expect(banner).toBeHidden();
});

test('is installable: manifest with standalone display and icons', async ({ request }) => {
  // Public: the manifest and icons are served without signing in.
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m).toMatchObject({ name: 'Fieldbook', display: 'standalone', start_url: '/today' });
  for (const icon of m.icons as { src: string }[]) {
    expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
  }
});

test('a thin progress bar shows from the tap until the next page is shown', async ({ page }) => {
  await page.goto('/today');
  const bar = page.getByTestId('navigation-progress');
  await expect(bar).toHaveAttribute('data-active', 'false');
  // Hold the next page's server response for a moment, as a slow connection would.
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/account**', async (route) => {
    await held;
    await route.continue();
  });
  await page
    .getByRole('navigation', { name: 'Main' })
    .filter({ visible: true })
    .getByRole('link', { name: 'Account' })
    .click();
  await expect(bar).toHaveAttribute('data-active', 'true');
  release();
  await expect(page).toHaveURL(/\/account$/);
  await expect(bar).toHaveAttribute('data-active', 'false');
});
