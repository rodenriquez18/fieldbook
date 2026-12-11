import { expect, type Page } from '@playwright/test';
import { firstLink, latestEmailTo } from './auth';
import { totp } from './totp';

/** Wait for the newest invite email to an address and return its link and the invite token. */
export async function inviteEmailTo(
  email: string,
  previousLink?: string,
): Promise<{ link: string; token: string }> {
  let link = '';
  await expect
    .poll(
      async () => {
        const mail = await latestEmailTo(email);
        link = mail ? firstLink(mail.html) : '';
        return link && link !== previousLink ? link : null;
      },
      { timeout: 15_000 },
    )
    .not.toBeNull();
  const next = new URL(link).searchParams.get('next') ?? '';
  const token = /token=([0-9a-f]{64})/.exec(decodeURIComponent(next))?.[1] ?? '';
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  return { link, token };
}

/** Complete first-time MFA setup on /mfa for an admin. */
export async function enrolMfa(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
}

export async function sendInvite(page: Page, email: string, role: string): Promise<void> {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('radio', { name: role, exact: true }).check();
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByText(`Invite sent to ${email}.`)).toBeVisible();
}
