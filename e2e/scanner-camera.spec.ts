import { expect, test } from '@playwright/test';
import { createMember, signInAs } from './support/auth';
import { memberOf } from './support/program';

/**
 * Regression (Rod, Dec 15: "start camera doesn't start the camera, even after allowing it"): the
 * scanner's camera stayed on for only a moment, because the camera turning "on" ended the session
 * that had opened it. With Chromium's fake camera, the viewfinder must keep a live stream.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium fake camera');

test('the scanner camera stays on after it starts', async ({ browser }) => {
  const owner = await createMember(['company_owner']);
  const operator = await memberOf(owner.organizationId, owner.organizationCode, ['operator']);
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, '/scan');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const viewfinder = page.locator('video');
  await expect(viewfinder).toBeVisible();
  await page.waitForTimeout(1500);
  const live = await viewfinder.evaluate((v: HTMLVideoElement) => {
    const s = v.srcObject as MediaStream | null;
    return {
      track: s?.getVideoTracks()[0]?.readyState ?? 'none',
      width: v.videoWidth,
      playing: !v.paused,
    };
  });
  expect(live).toEqual({ track: 'live', width: expect.any(Number), playing: true });
  expect(live.width).toBeGreaterThan(0);
});
