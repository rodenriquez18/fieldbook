import { expect, test, type Browser } from '@playwright/test';
import type { JobContext } from '../apps/worker/src/runner';
import { notifyHandler, slackText, type Notification } from '../apps/worker/src/jobs/notify';
import { scheduleTick } from '../apps/worker/src/jobs/schedule';
import { expectNoA11yViolations } from './support/a11y';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * M10 review and verification, through the screens (synthetic Program 000 copy).
 * - QA-024: a verified value is corrected by the factory; the old and new values, reason and time
 *   show on the run and review pages, and the run goes back to review.
 * - Live-photo request: a reviewer asks for one; the operator answers with the in-app camera.
 * - QA-029: a random request expires unanswered; the run is flagged and an audit opened, which
 *   blocks verification until its result is recorded.
 * - Disputes (EC-33): the owner disputes a rejection; a second reviewer upholds it.
 * - Slack (QA-063, QA-065, QA-068): every event was recorded with codes only for the demo channel;
 *   the worker posts there; links need a login and nothing in the app accepts Slack actions.
 */
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function signedIn(browser: Browser, email: string, path: string) {
  const page = await (await browser.newContext()).newPage();
  await signInAs(page, email, path);
  return page;
}

test('corrections, live-photo requests, audits, disputes and Slack notifications', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const reviewer = await createMember(['data_reviewer'], 'datafield');
  const reviewer2 = await createMember(['data_reviewer'], 'datafield');
  const expert = await createMember(['expert_reviewer'], 'datafield');
  const db = admin();
  await db.from('expert_profiles').insert({
    user_id: expert.userId,
    qualifications: 'Synthetic expert for e2e tests',
    synthetic: true,
  });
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

  // Production, then the sample is labelled.
  const op = await signedIn(browser, operator.email, `/runs/${program.runId}`);
  await op.getByLabel('Actual Cure temperature').fill('25');
  await op.getByLabel('Actual Humidity exposure').fill('90');
  await op.getByLabel('Actual Coating thickness').fill('100');
  await op.getByLabel('Steel panel, 100 × 150 mm').check();
  await op.getByRole('button', { name: 'Submit production log' }).click();
  const code = `FB-${program.code}-R001-S01`;
  await expect(op.getByText(code)).toBeVisible();
  const opApi = await apiAs(operator.email);
  expect((await opApi.rpc('scan_sample', { p_code: code, p_method: 'camera' })).error).toBeNull();
  const sample = must(await db.from('samples').select('id').eq('code', code).single(), 'sample');

  // Data review and expert verification (already covered by M3): the run is Verified.
  const revision = async () =>
    must(await db.from('runs').select('revision').eq('id', program.runId).single(), 'run').revision;
  const reviewerApi = await apiAs(reviewer.email);
  expect(
    (
      await reviewerApi.rpc('review_run', {
        p_run: program.runId,
        p_revision: await revision(),
        p_decision: 'verified',
        p_outcome: 'successful',
        p_note: '',
      })
    ).error,
  ).toBeNull();
  const expertApi = await apiAs(expert.email);
  expect(
    (
      await expertApi.rpc('expert_verify_run', {
        p_run: program.runId,
        p_revision: await revision(),
        p_decision: 'verified',
        p_outcome: 'successful',
        p_note: '',
      })
    ).error,
  ).toBeNull();

  // QA-024: the factory corrects the verified coating thickness.
  await op.reload();
  const thickness = op.getByRole('listitem').filter({ hasText: 'Coating thickness' }).first();
  await thickness.getByText('Correct Coating thickness').click();
  await thickness.getByLabel('Corrected Coating thickness', { exact: true }).fill('105');
  await thickness
    .getByLabel('Why Coating thickness is being corrected')
    .fill('Gauge showed 105 µm; 100 was a typing slip');
  await thickness.getByRole('button', { name: 'Save correction' }).click();
  const corrections = op.getByRole('region', { name: 'Corrections' });
  await expect(corrections.getByText('Coating thickness: 100 µm → 105 µm')).toBeVisible({
    timeout: 15_000,
  });
  await expect(corrections.getByText(/Gauge showed 105 µm; 100 was a typing slip/)).toBeVisible();
  await expectNoA11yViolations(op);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(op, testInfo, 'm10-run-corrections');

  const rev = await signedIn(browser, reviewer.email, `/review/${program.runId}`);
  await expect(rev.getByRole('region', { name: 'Corrections' })).toContainText(
    'Coating thickness: 100 µm → 105 µm',
  );
  await expect(rev.getByText('Corrected after verification')).toBeVisible();
  await expect(rev.getByText('Pending review').first()).toBeVisible();

  // A reviewer asks for a live photo; the operator answers with the in-app camera.
  const live = rev.getByRole('region', { name: 'Live-photo requests' });
  await live.getByLabel('Sample', { exact: true }).selectOption({ label: code });
  await live.getByLabel('Time limit (hours)').fill('2');
  await live.getByRole('button', { name: 'Request a live photo' }).click();
  await expect(live.getByText('Waiting')).toBeVisible({ timeout: 15_000 });
  const request = must(
    await db.from('evidence_requests').select('id, code').eq('sample_id', sample.id).single(),
    'request',
  );

  await op.goto(`/samples/${sample.id}`);
  const ask = op.getByRole('region', { name: 'Datafield asks for a live photo' });
  await expect(ask.getByText(request.code)).toBeVisible();
  await ask.getByRole('button', { name: 'Open camera' }).click();
  await ask.getByRole('button', { name: 'Take photo' }).click();
  await expect(ask.getByText(/Photo quality is fine|Keep this photo anyway/)).toBeVisible();
  const keep = ask.getByLabel(/Keep this photo anyway/);
  if (await keep.isVisible()) await keep.fill('Test camera: small synthetic frame');
  await ask.getByRole('button', { name: 'Send live photo' }).click();
  await expect(op.getByText('Live photo sent. Thank you.')).toBeVisible({ timeout: 30_000 });
  expect(
    must(
      await db.from('evidence_requests').select('status').eq('id', request.id).single(),
      'answered',
    ).status,
  ).toBe('answered');

  // QA-029: a random request runs out of time; the worker's sweep flags the run and opens an audit.
  await rev.reload();
  await live.getByLabel('Random samples across this program').fill('1');
  await live.getByRole('button', { name: 'Request random live photos' }).click();
  await expect(live.getByText('Waiting')).toBeVisible({ timeout: 15_000 });
  must(
    await db
      .from('evidence_requests')
      .update({
        requested_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        due_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .eq('sample_id', sample.id)
      .eq('status', 'requested')
      .select('id'),
    'expire',
  );
  const tick = await scheduleTick(db, {});
  expect(tick.evidenceRequests).toBe(1);
  await rev.reload();
  await expect(live.getByText('Expired')).toBeVisible();
  await expect(rev.getByText('Live-photo request expired unanswered')).toBeVisible();
  const audits = rev.getByRole('region', { name: 'Audits' });
  await expect(
    audits.getByText(/Live video call · Evidence request [A-Z0-9]{6} for/),
  ).toBeVisible();
  await expect(
    rev.getByText('This run has an open audit. Record its result before verifying.'),
  ).toBeVisible();
  await audits.getByLabel('Result').selectOption('passed');
  await audits.getByLabel('What the audit found').fill('Call held; samples shown with labels');
  await audits.getByRole('button', { name: 'Record the result' }).click();
  await expect(audits.getByText('Passed')).toBeVisible({ timeout: 15_000 });
  await expectNoA11yViolations(rev);
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(rev, testInfo, 'm10-review-controls');

  // Disputes: the reviewer rejects; the owner disputes; a second reviewer upholds it.
  expect(
    (
      await reviewerApi.rpc('review_run', {
        p_run: program.runId,
        p_revision: await revision(),
        p_decision: 'invalid',
        p_outcome: null,
        p_note: 'Photo label not readable',
      })
    ).error,
  ).toBeNull();
  const own = await signedIn(browser, owner.email, `/runs/${program.runId}`);
  const dispute = own.getByRole('region', { name: 'Dispute the rejection' });
  await dispute
    .getByLabel('Why the rejection is wrong')
    .fill('The label is readable in the live photo');
  await dispute.getByRole('button', { name: 'Open a dispute' }).click();
  await expect(dispute.getByText('Disputed: waiting for a second reviewer')).toBeVisible({
    timeout: 15_000,
  });

  const rev2 = await signedIn(browser, reviewer2.email, `/review/${program.runId}`);
  const decide = rev2.getByRole('region', { name: 'Dispute' });
  await expect(decide.getByText('The label is readable in the live photo')).toBeVisible();
  await decide.getByLabel('Decision', { exact: true }).selectOption('uphold');
  await decide.getByLabel('Reason for the decision').fill('Label readable in the live photo');
  await decide.getByRole('button', { name: 'Decide the dispute' }).click();
  await expect(decide.getByText('Dispute upheld')).toBeVisible({ timeout: 15_000 });
  expect(
    must(await db.from('runs').select('quality_status').eq('id', program.runId).single(), 'run')
      .quality_status,
  ).toBe('pending_review');

  // Slack: every event above was recorded for the demo channel, with codes only (QA-063, QA-068).
  const notes = must(
    await db
      .from('notifications')
      .select('id, channel, event, payload, link_path, status')
      .eq('run_id', program.runId)
      .order('created_at'),
    'notifications',
  );
  expect(new Set(notes.map((n) => n.event))).toEqual(
    new Set([
      'production_logged',
      'review_decision',
      'expert_decision',
      'correction',
      'evidence_request_expired',
      'dispute_opened',
    ]),
  );
  for (const n of notes) {
    expect(n.channel).toBe('demo');
    const text = slackText(
      { ...(n as unknown as Notification), thread_channel: null, thread_ts: null },
      'https://fieldbook.example.test',
    );
    for (const secret of ['Coating', 'µm', 'Gauge', 'label', operator.email, owner.email])
      expect(text).not.toContain(secret);
  }
  const posted: { channel: unknown }[] = [];
  const first = notes[0];
  if (!first) throw new Error('no notifications');
  await notifyHandler(
    db,
    { SLACK_BOT_TOKEN: 'xoxb-test', APP_URL: 'https://fieldbook.example.test' },
    async (_url, init) => {
      posted.push(JSON.parse(String(init.body)) as { channel: unknown });
      return new Response(JSON.stringify({ ok: true, channel: 'C-DEMO', ts: '1700000000.000001' }));
    },
  )({
    job: { payload: { notification_id: first.id } },
    signal: new AbortController().signal,
    once: async (_k: string, fn: () => Promise<void>) => {
      await fn();
      return 'done' as const;
    },
  } as unknown as JobContext);
  expect(posted).toEqual([expect.objectContaining({ channel: '#fieldbook-demo' })]);

  // QA-065: a Slack link needs a login, and nothing in the app accepts actions from Slack.
  const anonymous = await (await browser.newContext()).newPage();
  await anonymous.goto(first.link_path);
  await expect(anonymous).toHaveURL(/\/sign-in/);
  for (const path of ['/api/slack/actions', '/api/slack/interactions', '/api/slack/events']) {
    // Signed out: sent to sign-in, never handled.
    const out = await anonymous.request.post(path, {
      data: { type: 'block_actions' },
      maxRedirects: 0,
    });
    expect([307, 308, 404], path).toContain(out.status());
    if (out.status() !== 404) expect(out.headers().location ?? '', path).toContain('/sign-in');
    // Signed in, even as a reviewer: no such endpoint exists.
    const signedInRes = await rev2.request.post(path, { data: { type: 'block_actions' } });
    expect(signedInRes.status(), path).toBe(404);
  }
});
