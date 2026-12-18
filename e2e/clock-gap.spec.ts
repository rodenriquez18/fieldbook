import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * The phone's clock gap on field records (ADR 0009): a phone whose clock runs 5 minutes fast logs
 * production; the server keeps the gap and the reviewer sees "Phone clock 5 min fast", so the times
 * the operator saw can be lined up with the steps and sensors. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

test('a phone 5 minutes fast: the gap is kept and shown to the reviewer', async ({ browser }) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const db = admin();
  const ownerApi = await apiAs(owner.email);
  const ag = must(
    await db.from('agreements').select('terms_sha256').eq('id', program.agreementId).single(),
    'agreement',
  );
  must(
    await ownerApi.rpc('accept_agreement', {
      p_agreement: program.agreementId,
      p_full_name: 'Synthetic Owner',
      p_job_title: 'Company owner',
      p_terms_sha256: ag.terms_sha256 ?? '',
      p_ip: '127.0.0.1',
      p_user_agent: 'e2e',
    }),
    'accept',
  );
  must(await ownerApi.rpc('commit_run', { p_run: program.runId }), 'commit');

  // The operator's phone runs 5 minutes fast.
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    const RealDate = Date;
    const ahead = 5 * 60_000;
    class PhoneDate extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(RealDate.now() + ahead);
        else super(...(args as [string]));
      }
      static override now() {
        return RealDate.now() + ahead;
      }
    }
    globalThis.Date = PhoneDate as DateConstructor;
  });
  const page = await ctx.newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  await page.getByLabel('Actual Cure temperature').fill('26');
  await page.getByLabel('Actual Humidity exposure').fill('91');
  await page.getByLabel('Actual Coating thickness').fill('104');
  await page.getByLabel('Steel panel, 100 × 150 mm').check();
  await page.getByRole('button', { name: 'Submit production log' }).click();
  await expect
    .poll(async () => {
      const r = await db
        .from('runs')
        .select('production_device_offset_ms')
        .eq('id', program.runId)
        .single();
      return r.data?.production_device_offset_ms ?? null;
    })
    .not.toBeNull();
  const { production_device_offset_ms: gap } = must(
    await db.from('runs').select('production_device_offset_ms').eq('id', program.runId).single(),
    'run',
  );
  // 5 minutes, give or take the time the request took.
  expect(Math.abs((gap ?? 0) - 300_000)).toBeLessThan(30_000);

  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const rev = await (await browser.newContext()).newPage();
  await signInAs(rev, reviewer.email, `/review/${program.runId}`);
  await expect(rev.getByText('Phone clock 5 min fast')).toBeVisible();
});
