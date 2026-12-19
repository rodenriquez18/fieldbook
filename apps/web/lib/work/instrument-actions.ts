'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActiveUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from './actions';

/**
 * Instrument files (spec: Measurements and instrument data). The operator registers a CSV or log
 * export from a mixer, data logger or PLC with the run; the database checks the run and the
 * instrument, then the server signs an upload to a random path. After the upload, confirming it
 * queues the worker, which keeps the original unchanged and parses it into readings. A designer
 * maps an instrument's columns once per program.
 */
const uuid = z.string().uuid();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME = [
  'text/csv',
  'text/plain',
  'text/tab-separated-values',
  'application/vnd.ms-excel',
  XLSX,
];

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<ActionResult<T>> {
  await requireActiveUser();
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>
  )(fn, args);
  if (error) return { ok: false, message: error.message };
  return { ok: true, data: data as T };
}

export async function registerInstrumentFile(input: {
  runId: string;
  requestId: string;
  equipmentId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
}): Promise<ActionResult<{ fileId: string; signedUrl: string; mimeType: string }>> {
  const parsed = z
    .object({
      runId: uuid,
      requestId: uuid,
      equipmentId: uuid,
      fileName: z.string().min(1).max(200),
      // Browsers report CSV files differently (or not at all); anything else is refused.
      mimeType: z.string().transform((m) => (MIME.includes(m) ? m : m === '' ? 'text/csv' : m)),
      byteSize: z.number().int().positive().max(20971520),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .safeParse(input);
  if (!parsed.success)
    return { ok: false, message: 'Choose a CSV, text or Excel (.xlsx) file of up to 20 MB.' };
  // A browser that doesn't know .xlsx sends no type; the name says what it is.
  const p = {
    ...parsed.data,
    mimeType:
      input.mimeType === '' && /\.xlsx$/i.test(parsed.data.fileName) ? XLSX : parsed.data.mimeType,
  };
  const r = await rpc<{ id: string; storage_path: string }[]>('register_instrument_file', {
    p_run: p.runId,
    p_request_id: p.requestId,
    p_equipment: p.equipmentId,
    p_file_name: p.fileName,
    p_mime_type: p.mimeType,
    p_byte_size: p.byteSize,
    p_sha256: p.sha256,
  });
  if (!r.ok) return r;
  const row = r.data[0];
  if (!row) return { ok: false, message: 'The file could not be registered.' };
  // Authorised above by register_instrument_file (as the user); only now is the upload signed.
  const signed = await createAdminClient()
    .storage.from('instrument-files')
    .createSignedUploadUrl(row.storage_path);
  if (signed.error) return { ok: false, message: 'The upload could not be prepared. Try again.' };
  return {
    ok: true,
    data: { fileId: row.id, signedUrl: signed.data.signedUrl, mimeType: p.mimeType },
  };
}

export async function confirmInstrumentFile(
  runId: string,
  fileId: string,
): Promise<ActionResult<string>> {
  if (!uuid.safeParse(fileId).success || !uuid.safeParse(runId).success)
    return { ok: false, message: 'Some values are not valid.' };
  const r = await rpc<string>('confirm_instrument_file', { p_file: fileId });
  revalidatePath(`/runs/${runId}`);
  return r;
}

/** A designer maps an instrument's columns (time column plus column → variable). */
export async function saveInstrumentMapping(fd: FormData): Promise<ActionResult<string>> {
  const text = (k: string) => String(fd.get(k) ?? '').trim();
  const programId = text('programId');
  const equipmentId = text('equipmentId');
  const runId = text('runId');
  const timeColumn = text('timeColumn');
  if (![programId, equipmentId, runId].every((v) => uuid.safeParse(v).success) || !timeColumn)
    return { ok: false, message: 'Choose the time column.' };
  const columns = fd
    .getAll('column')
    .map(String)
    .map((column, i) => ({ column, variable_key: String(fd.getAll('variable')[i] ?? '') }))
    .filter((c) => c.variable_key !== '');
  if (columns.length === 0) return { ok: false, message: 'Map at least one column to a variable.' };
  const r = await rpc<string>('save_instrument_mapping', {
    p_program: programId,
    p_equipment: equipmentId,
    p_time_column: timeColumn,
    p_columns: columns,
  });
  revalidatePath(`/runs/${runId}`);
  return r;
}

/**
 * How far the logger's clock was off (logger minus true time, in seconds), noted at the equipment
 * check (ADR 0009). Readings stay as uploaded; the offset lines them up with the run's steps.
 */
export async function setInstrumentClockOffset(fd: FormData): Promise<ActionResult> {
  const fileId = String(fd.get('fileId') ?? '');
  const runId = String(fd.get('runId') ?? '');
  const raw = String(fd.get('seconds') ?? '')
    .trim()
    .replace(',', '.');
  const seconds = Number(raw);
  if (!uuid.safeParse(fileId).success || !uuid.safeParse(runId).success)
    return { ok: false, message: 'Something went wrong. Reload the page.' };
  if (raw === '' || !Number.isFinite(seconds) || Math.abs(seconds) > 86400)
    return { ok: false, message: 'Seconds: a number, positive if the logger was ahead.' };
  const r = await rpc<null>('set_instrument_clock_offset', { p_file: fileId, p_seconds: seconds });
  revalidatePath(`/runs/${runId}`);
  return r.ok ? { ok: true, data: undefined } : r;
}

/** Put a machine of the company's register (Tenkara's sensor kit included) on a run (ADR 0009). */
export async function attachRunEquipment(input: {
  runId: string;
  code: string;
  method: 'camera' | 'typed';
}): Promise<ActionResult<string>> {
  if (!uuid.safeParse(input.runId).success || !/^\s*eq-[0-9a-f]{8}\s*$/i.test(input.code))
    return { ok: false, message: 'That is not an equipment code (EQ- and 8 characters).' };
  const r = await rpc<string>('attach_run_equipment', {
    p_run: input.runId,
    p_code: input.code,
    p_method: input.method,
  });
  revalidatePath(`/runs/${input.runId}`);
  return r;
}

const equipmentCode = z
  .string()
  .regex(/^\s*eq-[0-9a-f]{8}\s*$/i)
  .transform((s) => s.trim().toUpperCase());

/** A machine of the company's register by its QR code, to list it in an equipment check. */
export async function lookupEquipment(
  code: string,
): Promise<
  ActionResult<{ code: string; name: string; model: string; calibrated: boolean; retired: boolean }>
> {
  const parsed = equipmentCode.safeParse(code);
  if (!parsed.success)
    return { ok: false, message: 'That is not an equipment code (EQ- and 8 characters).' };
  await requireActiveUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from('equipment')
    .select('label_code, name, model, calibration_certificate, calibration_valid_until, retired_at')
    .eq('label_code', parsed.data)
    .maybeSingle();
  if (!data)
    return { ok: false, message: `No equipment with code ${parsed.data} in your register.` };
  const today = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    data: {
      code: data.label_code,
      name: data.name,
      model: data.model,
      calibrated:
        Boolean(data.calibration_certificate?.trim()) &&
        Boolean(data.calibration_valid_until && data.calibration_valid_until >= today),
      retired: data.retired_at !== null,
    },
  };
}

/**
 * Record an equipment check before the first batch (ADR 0009). The phone's clock goes with it in
 * the x-device-now header, as for photos: the database checks it is within 2 minutes.
 */
export async function recordEquipmentCheck(input: {
  runId: string;
  items: { code: string; method: 'camera' | 'typed'; readingOk: boolean }[];
  note?: string;
  deviceNow: string;
}): Promise<ActionResult<string>> {
  const parsed = z
    .object({
      runId: uuid,
      items: z
        .array(
          z.object({
            code: equipmentCode,
            method: z.enum(['camera', 'typed']),
            readingOk: z.boolean(),
          }),
        )
        .min(1)
        .max(50),
      note: z.string().max(2000).optional(),
      deviceNow: z.string().datetime({ offset: true }),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: 'Scan at least one machine.' };
  await requireActiveUser();
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
    ) => {
      setHeader(
        n: string,
        v: string,
      ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
    }
  )
    .call(supabase, 'record_equipment_check', {
      p_run: parsed.data.runId,
      p_items: parsed.data.items.map((i) => ({
        code: i.code,
        method: i.method,
        reading_ok: i.readingOk,
      })),
      p_note: parsed.data.note ?? '',
    })
    .setHeader('x-device-now', parsed.data.deviceNow);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/runs/${parsed.data.runId}`);
  return { ok: true, data: String(data) };
}
