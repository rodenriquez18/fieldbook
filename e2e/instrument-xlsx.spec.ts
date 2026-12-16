import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { instrumentHandler } from '../apps/worker/src/jobs/instrument';
import type { JobContext } from '../apps/worker/src/runner';
import { admin, apiAs, signInAs } from './support/auth';
import { copyProgram000, memberOf } from './support/program';
import { captureReviewScreenshots } from './support/screenshots';

/**
 * Excel instrument exports (spec: Measurements and instrument data). The operator attaches a mixer
 * log saved as .xlsx; the original is stored as .xlsx, unchanged; the worker reads its first sheet
 * with the instrument's saved column mapping, and the 85 °C spike is an excursion against the
 * 25 ± 2 °C target, exactly as with a CSV (QA-028). SYNTHETIC data only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Desktop Chromium and Pixel 7');
test.setTimeout(180_000);

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const workbook = readFileSync(
  new URL('../apps/worker/src/jobs/__fixtures__/logger.xlsx', import.meta.url),
);

function must<T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? 'no data'}`);
  return r.data as NonNullable<T>;
}

async function parse(fileId: string) {
  const ctx = {
    job: { payload: { instrument_file_id: fileId } },
    signal: new AbortController().signal,
    once: async (_: string, fn: () => Promise<void>) => {
      await fn();
      return 'done' as const;
    },
  } as unknown as JobContext;
  await instrumentHandler(admin())(ctx);
}

test('an Excel logger export is stored as is and read into a series', async ({
  browser,
}, testInfo) => {
  const program = await copyProgram000();
  const owner = await memberOf(program.orgId, program.orgCode, ['company_owner']);
  const operator = await memberOf(program.orgId, program.orgCode, ['operator']);
  const db = admin();
  const mixer = must(
    await db
      .from('equipment')
      .insert({ organization_id: program.orgId, name: 'Mixer logger MX-2' })
      .select('id')
      .single(),
    'equipment',
  );
  // The instrument's columns were mapped on an earlier run.
  must(
    await db
      .from('instrument_mappings')
      .insert({
        program_id: program.programId,
        equipment_id: mixer.id,
        time_column: 'Time',
        columns: [{ column: 'Temp (°C)', variable_key: 'cure_temperature' }],
      })
      .select('id'),
    'mapping',
  );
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

  const page = await (await browser.newContext()).newPage();
  await signInAs(page, operator.email, `/runs/${program.runId}`);
  const files = page.getByRole('region', { name: 'Instrument files' });
  await files
    .getByLabel('Instrument', { exact: true })
    .selectOption({ label: 'Mixer logger MX-2' });
  await files.getByLabel('Export file (CSV, text or Excel .xlsx)').setInputFiles({
    name: 'mixer-mx2.xlsx',
    mimeType: XLSX,
    buffer: workbook,
  });
  await files.getByRole('button', { name: 'Attach file' }).click();
  await expect(files.getByText('mixer-mx2.xlsx attached. Fieldbook is reading it.')).toBeVisible({
    timeout: 30_000,
  });
  const file = must(
    await db
      .from('instrument_files')
      .select('id, status, storage_path, mime_type, sha256')
      .eq('run_id', program.runId)
      .single(),
    'file',
  );
  expect(file.mime_type).toBe(XLSX);
  expect(file.storage_path).toMatch(/\.xlsx$/);

  await parse(file.id);
  const parsed = must(
    await db.from('instrument_files').select('status').eq('id', file.id).single(),
    'parsed',
  );
  expect(parsed.status).toBe('parsed');
  // The stored original is the workbook, byte for byte.
  const stored = must(
    await db.storage.from('instrument-files').download(file.storage_path),
    'download',
  );
  expect(Buffer.from(await stored.arrayBuffer()).equals(workbook)).toBe(true);

  await page.reload();
  const shown = (text: string) => files.getByText(text, { exact: true }).filter({ visible: true });
  await expect(files.getByText('Read', { exact: true })).toBeVisible();
  await expect(shown('24.5–85')).toBeVisible();
  await expect(shown('Excursion')).toBeVisible();
  if (testInfo.project.name === 'desktop-chromium')
    await captureReviewScreenshots(page, testInfo, 'instrument-xlsx');
});
