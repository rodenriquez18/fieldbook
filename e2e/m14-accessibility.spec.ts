import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';
import { totp } from './support/totp';

/**
 * M14 accessibility pass (spec: Interface design). Every main page, as Tenkara staff and as a
 * manufacturer, on all four devices: an axe scan for WCAG 2.2 AA, and on phones and tablets the
 * factory-ready rule that every control is at least 44 px tall (inline links in running text are
 * exempt, as in WCAG 2.5.8). SYNTHETIC data only.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function withTwoStep(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, '/today');
  await expect(page).toHaveURL(/\/mfa$/);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())?.trim() ?? '';
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page).toHaveURL(/\/today$/);
  return page;
}

/** Visible controls shorter than 44 px, described for the failure message. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, [role="button"], a[href], input:not([type="hidden"]), select, textarea, summary',
    );
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
      // Inline links inside running text are exempt (WCAG 2.5.8 inline exception).
      if (el.tagName === 'A' && el.closest('p') && !el.closest('nav')) continue;
      // A checkbox or radio counts by its label, which is the real touch target.
      if (el instanceof HTMLInputElement && ['checkbox', 'radio'].includes(el.type)) {
        const label =
          el.closest('label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
        if (label && label.getBoundingClientRect().height >= 44) continue;
      }
      if (r.height < 44) {
        const name = (
          el.getAttribute('aria-label') ??
          el.textContent ??
          el.getAttribute('name') ??
          ''
        )
          .trim()
          .slice(0, 40);
        out.push(
          `${el.tagName.toLowerCase()}${el.getAttribute('type') ? `[${el.getAttribute('type')}]` : ''} "${name}" ${Math.round(r.height)}px`,
        );
      }
    }
    return out;
  });
}

const problems: string[] = [];

/** "Namespace.key" for every top-level namespace in the English messages: a missing translation. */
const UNTRANSLATED = new RegExp(
  `\\b(?:${Object.keys(
    JSON.parse(
      readFileSync(new URL('../apps/web/messages/en.json', import.meta.url), 'utf8'),
    ) as object,
  ).join('|')})(?:\\.[a-z][A-Za-z0-9_]*)+\\b`,
);

/** Collects every problem on every page, so one run reports them all. */
async function check(page: Page, path: string, touch: boolean) {
  const res = await page.goto(path);
  if ((res?.status() ?? 500) >= 400) problems.push(`${path}: HTTP ${res?.status()}`);
  await page.waitForLoadState('networkidle');
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  for (const v of axe.violations)
    problems.push(
      `${path}: axe ${v.id} (${v.nodes
        .map((n) => n.target.join(' '))
        .join(', ')
        .slice(0, 200)})`,
    );
  if (touch) for (const t of await smallTargets(page)) problems.push(`${path}: ${t}`);
  // A missing translation shows its key (e.g. "Company.serialNumber"): never ship one.
  const keys = await page.evaluate(
    (source) => Array.from(document.body.innerText.matchAll(new RegExp(source, 'g')), (m) => m[0]),
    UNTRANSLATED.source,
  );
  for (const k of keys) problems.push(`${path}: untranslated key ${k}`);
}

test('every main page passes WCAG 2.2 AA and the 44 px touch-target rule', async ({
  browser,
}, testInfo) => {
  const touch = testInfo.project.name !== 'desktop-chromium';
  const program = await copyProgram000();
  const db = admin();
  const staff = await createMember(
    ['admin', 'program_designer', 'data_reviewer', 'payment_approver', 'finance'],
    'datafield',
  );
  const maker = await memberOf(program.orgId, program.orgCode, ['company_owner', 'operator']);

  // A produced run, so run, sample, review and payment pages have content.
  const makerApi = await apiAs(maker.email);
  const ag = must(
    await db.from('agreements').select('terms_sha256').eq('id', program.agreementId).single(),
    'agreement',
  );
  must(
    await makerApi.rpc('accept_agreement', {
      p_agreement: program.agreementId,
      p_full_name: 'Synthetic Owner',
      p_job_title: 'Company owner',
      p_terms_sha256: ag.terms_sha256 ?? '',
      p_ip: '127.0.0.1',
      p_user_agent: 'e2e',
    }),
    'accept',
  );
  must(await makerApi.rpc('commit_run', { p_run: program.runId }), 'commit');
  const op = await (await browser.newContext()).newPage();
  await signInAs(op, maker.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  await expect(op.getByText(`FB-${program.code}-R001-S01`)).toBeVisible();
  const sample = must(
    await db.from('samples').select('id').eq('code', `FB-${program.code}-R001-S01`).single(),
    'sample',
  );

  // Manufacturer pages.
  for (const path of [
    '/today',
    '/tasks',
    '/scan',
    '/samples',
    `/samples/${sample.id}`,
    `/runs/${program.runId}`,
    `/agreements/${program.agreementId}`,
    '/company',
    '/compliance',
    '/company/payments',
    '/sops',
    '/materials',
    '/account',
    '/guide',
  ])
    await check(op, path, touch);
  // The designed not-found page: same answer for "missing" and "not yours" (QA-001).
  const missing = await op.goto('/runs/00000000-0000-4000-8000-000000000000');
  if (missing?.status() !== 404) problems.push(`not-found page: HTTP ${missing?.status()}`);
  await expect(op.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  const axe404 = await new AxeBuilder({ page: op })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  for (const v of axe404.violations) problems.push(`not-found page: axe ${v.id}`);
  if (testInfo.project.name === 'desktop-chromium') {
    await op.goto('/company');
    await captureReviewScreenshots(op, testInfo, 'm14-company');
  }

  // Tenkara staff pages.
  const st = await withTwoStep(browser, staff.email);
  const p = `/programs/${program.programId}`;
  for (const path of [
    '/today',
    '/programs',
    p,
    `${p}/design`,
    `${p}/preview`,
    `${p}/progress`,
    `${p}/manufacturers`,
    `${p}/manufacturers/${program.orgId}`,
    `${p}/dataset`,
    `/runs/${program.runId}`,
    `/samples/${sample.id}`,
    '/review',
    `/review/${program.runId}`,
    `/storage/${program.programId}`,
    // Per-assignment payment pages exist only once a real run has earned; m11-payments scans them.
    '/payments',
    '/people',
    '/experts',
    '/approvals',
    '/jobs',
    '/approved-equipment',
    '/account',
  ])
    await check(st, path, touch);
  if (testInfo.project.name === 'desktop-chromium') {
    await st.goto(p);
    await captureReviewScreenshots(st, testInfo, 'm14-program');
  }

  // Signed out.
  const anon = await (await browser.newContext()).newPage();
  await check(anon, '/sign-in', touch);
  expect(problems).toEqual([]);
});
