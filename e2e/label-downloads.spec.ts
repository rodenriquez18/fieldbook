import { expect, test } from '@playwright/test';
import { admin, apiAs, createMember, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';

/**
 * Label downloads (Ben: "download barcodes for testing"; decision 0006): the label sheet as a PDF
 * file, or one sample's QR code as a PNG image. A download is a print: the operator's first one is
 * the first print, a second needs a supervisor with a reason (logged on the samples), and Tenkara
 * staff download without printing anything. SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(120_000);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}
const PNG = [0x89, 0x50, 0x4e, 0x47];

test('labels download as a PDF file and as one QR image, under the print rules', async ({
  browser,
}) => {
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
  must(
    await (
      await apiAs(operator.email)
    ).rpc('log_production', {
      p_run: program.runId,
      p_request_id: crypto.randomUUID(),
      p_produced_at: new Date().toISOString(),
      p_values: {
        cure_temperature: { value: 25 },
        humidity_exposure: { value: 90 },
        coating_thickness: { value: 100 },
        substrate: { value: 'Steel panel, 100 × 150 mm' },
      },
    }),
    'production',
  );
  const s1 = `FB-${program.code}-R001-S01`;
  const url = `/runs/${program.runId}/labels`;

  // The operator's first download is the first print: one sample's QR code as a PNG.
  const op = await (await browser.newContext()).newPage();
  await signInAs(op, operator.email, `/runs/${program.runId}`);
  const png = await op.request.get(`${url}?label=${s1}`);
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type']).toBe('image/png');
  expect(png.headers()['content-disposition']).toBe(`attachment; filename="${s1}.png"`);
  expect([...(await png.body()).subarray(0, 4)]).toEqual(PNG);
  expect((await op.request.get(`${url}?label=FB-000-R999-S99`)).status()).toBe(404);
  // A second download is a reprint: refused for an operator.
  const again = await op.request.get(`${url}?download=1`);
  expect(again.status()).toBe(403);
  expect(await again.text()).toContain('ask a supervisor to reprint');

  // The company owner downloads the sheet again with a reason; it is logged on every sample.
  const o = await (await browser.newContext()).newPage();
  await signInAs(o, owner.email, `/runs/${program.runId}`);
  await o.getByLabel('What to reprint or download').selectOption('pdf');
  await o.getByLabel('Reason for reprinting').fill('Label smudged in the humidity chamber');
  const pdf = await o.request.get(
    `${url}?label=pdf&download=1&reason=Label%20smudged%20in%20the%20humidity%20chamber`,
  );
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-disposition']).toMatch(/^attachment; filename="labels-/);
  const logged = must(
    await db
      .from('custody_events')
      .select('note, samples!inner ( run_id )')
      .eq('kind', 'label_reprinted')
      .eq('samples.run_id', program.runId),
    'custody',
  );
  expect(logged.map((e) => e.note)).toContain('Label smudged in the humidity chamber');

  // Tenkara staff download without printing anything.
  const staff = await createMember(['program_designer'], 'datafield');
  const d = await (await browser.newContext()).newPage();
  await signInAs(d, staff.email, `/runs/${program.runId}`);
  for (let i = 0; i < 2; i++)
    expect((await d.request.get(`${url}?label=${s1}`)).status()).toBe(200);
});
