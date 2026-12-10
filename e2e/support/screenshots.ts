import type { Page, TestInfo } from '@playwright/test';

/** The three widths every UI pull request shows (design.md, PR template). */
export const REVIEW_WIDTHS = [375, 768, 1280] as const;

/**
 * Capture full-page screenshots at 375, 768 and 1280 px and attach them to the
 * test report, so the PR can link them. Restores the original viewport.
 */
export async function captureReviewScreenshots(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<void> {
  const original = page.viewportSize();
  for (const width of REVIEW_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const body = await page.screenshot({ fullPage: true });
    await testInfo.attach(`${name}-${width}px`, { body, contentType: 'image/png' });
  }
  if (original) await page.setViewportSize(original);
}
