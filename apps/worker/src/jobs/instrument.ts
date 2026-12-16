import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobHandler } from '../runner.js';
import { looksLikeZip, readXlsxRows, XLSX_MIME } from './xlsx.js';

/**
 * instrument.parse (spec: Measurements and instrument data). For one received instrument file (CSV,
 * tab-separated or text, or an Excel .xlsx read from its first worksheet):
 * 1. download the original (never modified) and recompute its SHA-256;
 * 2. without a column mapping for this instrument and program, report the columns found, so a
 *    designer can map them;
 * 3. otherwise read each mapped column into timestamped readings. The database summarises each
 *    series and flags excursions against the run's target (QA-028).
 * Recording is idempotent: a parsed file is never parsed twice.
 */
export interface Mapping {
  readonly time_column: string;
  readonly columns: readonly { readonly column: string; readonly variable_key: string }[];
}

export type ParseResult =
  | { status: 'needs_mapping'; columns: string[] }
  | { status: 'failed'; detail: string }
  | {
      status: 'parsed';
      series: { variable_key: string; readings: [string, number][] }[];
    };

export const MAX_ROWS = 100_000;

/** Split delimited text into rows, honouring double-quoted fields. */
export function splitRows(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '');
  const firstLine = body.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) ?? '';
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length] as const);
  const delimiter = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== '') && !(r[0] ?? '').startsWith('#'));
}

/** The offset (ms) of a time zone at a given UTC instant. */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Read a logger timestamp. ISO 8601 with an offset is taken as written; one without an offset
 * ("2026-12-14 08:00:00" or "2026-12-14T08:00") is local time in the company's time zone.
 */
export function readTime(raw: string, timeZone: string): string | null {
  const s = raw.trim();
  const m =
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      s,
    );
  if (!m) return null;
  const [, y = '', mo = '', d = '', h = '', mi = '', sec = '0', frac = '', zone] = m;
  if (zone) {
    const t = Date.parse(s.replace(' ', 'T'));
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec, Math.round(Number(frac || 0) * 1000));
  // Two passes settle the offset around daylight-saving changes.
  let utc = naive - zoneOffsetMs(naive, timeZone);
  utc = naive - zoneOffsetMs(utc, timeZone);
  return new Date(utc).toISOString();
}

export function parseInstrumentFile(
  text: string,
  mapping: Mapping | null,
  timeZone: string,
): ParseResult {
  return parseInstrumentRows(splitRows(text), mapping, timeZone);
}

/**
 * Read an instrument file's bytes: an Excel workbook (.xlsx, by type or by its zip signature) is
 * read from its first worksheet, anything else as delimited text.
 */
export function parseInstrumentBytes(
  bytes: Uint8Array,
  mimeType: string,
  mapping: Mapping | null,
  timeZone: string,
): ParseResult {
  if (mimeType === XLSX_MIME || looksLikeZip(bytes)) {
    let rows: string[][];
    try {
      rows = readXlsxRows(bytes);
    } catch (err) {
      const why = err instanceof Error ? err.message : 'unreadable';
      return { status: 'failed', detail: `The Excel file could not be read (${why})` };
    }
    return parseInstrumentRows(rows, mapping, timeZone);
  }
  return parseInstrumentFile(new TextDecoder().decode(bytes), mapping, timeZone);
}

export function parseInstrumentRows(
  rows: string[][],
  mapping: Mapping | null,
  timeZone: string,
): ParseResult {
  const header = rows[0];
  if (!header || rows.length < 2) return { status: 'failed', detail: 'The file has no data rows' };
  if (!mapping) return { status: 'needs_mapping', columns: header.filter((h) => h !== '') };
  if (rows.length - 1 > MAX_ROWS)
    return { status: 'failed', detail: `The file has more than ${MAX_ROWS} rows; split it` };
  const index = (name: string) => header.findIndex((h) => h === name);
  const missing = [mapping.time_column, ...mapping.columns.map((c) => c.column)].filter(
    (c) => index(c) < 0,
  );
  if (missing.length)
    return {
      status: 'failed',
      detail: `Column ${missing.map((c) => `"${c}"`).join(', ')} not found; the file has ${header.join(', ')}`,
    };
  const ti = index(mapping.time_column);
  const series = mapping.columns.map((c) => ({
    variable_key: c.variable_key,
    at: index(c.column),
    readings: [] as [string, number][],
  }));
  for (const [i, row] of rows.entries()) {
    if (i === 0) continue;
    const r = i;
    const at = readTime(row[ti] ?? '', timeZone);
    if (!at)
      return {
        status: 'failed',
        detail: `Row ${r + 1}: time "${row[ti] ?? ''}" could not be read`,
      };
    for (const s of series) {
      const cell = (row[s.at] ?? '').trim();
      if (cell === '') continue;
      const value = Number(cell);
      if (!Number.isFinite(value))
        return { status: 'failed', detail: `Row ${r + 1}: "${cell}" is not a number` };
      s.readings.push([at, value]);
    }
  }
  return {
    status: 'parsed',
    series: series.map(({ variable_key, readings }) => ({ variable_key, readings })),
  };
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function instrumentHandler(db: SupabaseClient): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.instrument_file_id ?? '');
    const ctx = await db.rpc('instrument_parse_context', { p_file: id });
    if (ctx.error || !ctx.data) throw new Error(`instrument file ${id} not found`);
    const c = ctx.data as {
      storage_path: string;
      mime_type?: string;
      status: string;
      time_zone: string | null;
      mapping: Mapping | null;
    };
    if (c.status === 'parsed') return;
    const download = await db.storage.from('instrument-files').download(c.storage_path);
    if (download.error) throw new Error(`download failed: ${download.error.message}`);
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    const result = parseInstrumentBytes(bytes, c.mime_type ?? '', c.mapping, c.time_zone ?? 'UTC');
    const rec = await db.rpc('record_instrument_parse', {
      p_file: id,
      p_sha256: sha256(bytes),
      p_result: result,
    });
    if (rec.error) throw new Error(`record_instrument_parse failed: ${rec.error.message}`);
  };
}
