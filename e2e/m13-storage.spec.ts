import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { DriveClient } from '../apps/worker/src/drive/client';
import { driveCopyHandler, storageArchiveHandler } from '../apps/worker/src/jobs/drive';
import type { JobContext } from '../apps/worker/src/runner';
import { expectNoA11yViolations } from './support/a11y';
import { admin, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';
import { totp } from './support/totp';

/**
 * M13 Storage and retention, through the screens. A received original is copied to Google Drive by
 * the worker's real jobs, with a fake Drive standing in for Google: the first copy fails and the
 * original is preserved (QA-021); a second copy is proven by size and checksum. The admin sets a
 * retention policy and closes the program; when the time has passed, the restore test returns the
 * wrong bytes, so deletion is prevented, logged and reported (QA-022). SYNTHETIC data only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function withTwoStep(browser: Browser, email: string, path: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await page.goto(path);
  return page;
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** A stand-in for Google Drive: it can fail uploads or return tampered bytes on restore. */
function fakeDrive(
  mode: 'fail_upload' | 'ok' | 'tampered',
  files: Map<string, Uint8Array>,
): DriveClient {
  let n = 0;
  return {
    rootId: 'shared-drive',
    createFolder: async () => `folder-${randomUUID().slice(0, 8)}-${++n}`,
    upload: async (_name, _parent, bytes) => {
      if (mode === 'fail_upload') throw new Error('Drive request failed (503)');
      const id = `file-${randomUUID().slice(0, 8)}`;
      files.set(id, bytes);
      return { id, size: bytes.byteLength, sha256: sha256(bytes) };
    },
    download: async (id) => {
      if (mode === 'tampered') return new TextEncoder().encode('not the original');
      const b = files.get(id);
      if (!b) throw new Error('Drive request failed (404)');
      return b;
    },
  };
}

const jobFor = (fileCopyId: string) =>
  ({
    job: { payload: { file_copy_id: fileCopyId } },
    signal: new AbortController().signal,
    once: async (_k: string, fn: () => Promise<void>) => {
      await fn();
      return 'done' as const;
    },
  }) as unknown as JobContext;

test('QA-021 and QA-022: failed Drive copy and failed restore never delete the original', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const db = admin();
  const adminUser = await createMember(['admin'], 'datafield');
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);

  // A received original, stored as the device would upload it.
  const bytes = new TextEncoder().encode(`synthetic photo ${randomUUID()}`);
  const path = `${program.runId}/${randomUUID()}.jpg`;
  must(
    await db.storage.from('evidence-originals').upload(path, bytes, { contentType: 'image/jpeg' }),
    'upload',
  );
  const evidence = must(
    await db
      .from('evidence')
      .insert({
        run_id: program.runId,
        kind: 'photo',
        storage_path: path,
        mime_type: 'image/jpeg',
        byte_size: bytes.byteLength,
        sha256: sha256(bytes),
        capture_method: 'in_app',
        request_id: randomUUID(),
        status: 'received',
        received_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
    'evidence',
  );
  const copy = must(
    await db.from('file_copies').select('id, drive_status').eq('file_id', evidence.id).single(),
    'file copy',
  );
  expect(copy.drive_status).toBe('pending');
  const stillStored = async () =>
    (await db.storage.from('evidence-originals').download(path)).data?.size === bytes.byteLength;

  // QA-021: the Drive copy fails.
  const driveFiles = new Map<string, Uint8Array>();
  await driveCopyHandler(db, fakeDrive('fail_upload', driveFiles))(jobFor(copy.id));
  const page = await withTwoStep(browser, adminUser.email, `/storage/${program.programId}`);
  await expect(
    page.getByRole('heading', { name: `Storage: Program ${program.code}` }),
  ).toBeVisible();
  await expect(page.getByTestId('summary-failed')).toHaveText('1');
  const problems = page.getByRole('list', { name: 'Files needing attention' });
  await expect(problems).toContainText('Copy failed');
  await expect(problems).toContainText('Drive request failed (503)');
  await expect(problems).toContainText('The original is kept in Supabase.');
  expect(await stillStored()).toBe(true);
  await expectNoA11yViolations(page);

  // A second attempt succeeds and is proven by size and checksum.
  await driveCopyHandler(db, fakeDrive('ok', driveFiles))(jobFor(copy.id));
  await page.reload();
  await expect(page.getByTestId('summary-copied')).toHaveText('1');
  await expect(page.getByTestId('summary-failed')).toHaveText('0');

  // The admin sets a 1-day retention policy (default never) and closes the program.
  await expect(page.getByTestId('retention-policy')).toContainText('Never archive');
  await page.getByLabel('Days after closing', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Save policy' }).click();
  await expect(page.getByTestId('retention-policy')).toContainText(
    'Archive 1 day after the program closes',
  );
  await page.getByRole('button', { name: 'Close program' }).click();
  await expect(page.getByTestId('retention-policy')).toContainText('Program closed on');
  await expect(page.getByRole('button', { name: 'Close program' })).toHaveCount(0);

  // Two days later the archive attempt runs, but the restore test returns the wrong bytes.
  must(
    await db
      .from('programs')
      .update({ closed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() })
      .eq('id', program.programId)
      .select('id'),
    'backdate',
  );
  await storageArchiveHandler(db, fakeDrive('tampered', driveFiles))(jobFor(copy.id));
  await page.reload();
  const log = page.getByRole('list', { name: 'Archive log' });
  await expect(log).toContainText('Refused, nothing deleted');
  await expect(log).toContainText('Restore test failed');
  await expect(page.getByTestId('summary-restoreFailed')).toHaveText('1');
  await expect(page.getByTestId('summary-archived')).toHaveText('0');
  expect(await stillStored()).toBe(true);
  // Reported on Slack's channel for this program: codes only.
  const notice = must(
    await db
      .from('notifications')
      .select('payload, link_path')
      .eq('program_id', program.programId)
      .eq('event', 'archive_refused')
      .single(),
    'report',
  );
  expect(notice.payload).toEqual({ program: program.code, flags: 1 });
  expect(notice.link_path).toBe(`/storage/${program.programId}`);
  await expectNoA11yViolations(page);
  await captureReviewScreenshots(page, testInfo, 'm13-storage');

  // Manufacturers never see storage records.
  const ownerPage = await (await browser.newContext()).newPage();
  await signInAs(ownerPage, owner.email);
  const res = await ownerPage.goto(`/storage/${program.programId}`);
  expect(res?.status()).toBe(404);
});
