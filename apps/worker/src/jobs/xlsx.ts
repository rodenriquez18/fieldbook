import { inflateRawSync } from 'node:zlib';

/**
 * A small, dependency-free reader for instrument exports saved as Excel (.xlsx). It returns the
 * first worksheet as rows of text, like a CSV, so the instrument parser treats both the same way.
 *
 * An .xlsx file is a zip of XML parts. Read here: the workbook (which sheet is first), shared
 * strings, number formats (to tell a date cell from a number) and the first sheet's cells. Cell
 * values only: formulas use their saved result, and formatting, charts and other sheets are ignored.
 * A date or time cell becomes "YYYY-MM-DD HH:MM:SS" with no offset, i.e. the company's local time,
 * which is how Excel stores it.
 */

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_UNZIPPED = 200 * 1024 * 1024;

/** True for a zip file (an .xlsx is one), by its first bytes. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** The named entries of a zip file, decompressed (stored and deflate only). */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: the last "PK\x05\x06" (a comment of up to 64 KB may follow it).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('damaged zip entry');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + compressed);
    total += size;
    if (total > MAX_UNZIPPED) throw new Error('the workbook is too large once unpacked');
    if (method === 0) out.set(name, new Uint8Array(data));
    else if (method === 8)
      out.set(name, new Uint8Array(inflateRawSync(data, { maxOutputLength: size || undefined })));
    else throw new Error(`unsupported zip compression ${method}`);
  }
  return out;
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

/** The text of every <t> inside a fragment (rich text is split across runs). */
const textOf = (xml: string) =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)]
    .map((m) => decodeXml(m[1] ?? ''))
    .join('');

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** Built-in date and time formats (ECMA-376 18.8.30). */
const BUILT_IN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Is a custom number format a date or time? (Ignores quoted text, escapes and colours.) */
export function isDateFormat(code: string): boolean {
  const bare = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '');
  return /[dmyhs]/i.test(bare) && !/^[#0.,%\s]*$/.test(bare);
}

/** Excel serial date (1900 system; the 1904 system when the workbook says so) to local text. */
export function serialToLocal(serial: number, date1904 = false): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const ms = Math.round((serial * 86_400_000) / 1000) * 1000;
  const d = new Date(epoch + ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** Column letters of a cell reference ("AB12") to a 0-based index. */
function columnIndex(ref: string): number {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(ref)?.[0] ?? '') n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** The first worksheet as rows of text. Empty rows are dropped. */
export function readXlsxRows(bytes: Uint8Array): string[][] {
  const files = unzip(bytes);
  const text = (name: string) => {
    const f = files.get(name);
    return f ? new TextDecoder().decode(f) : null;
  };
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new Error('not an Excel workbook');
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\sdate1904="(?:1|true)"/.test(workbook);

  // The first sheet in the workbook's order, through its relationship.
  const firstSheet = /<(?:\w+:)?sheet\b[^>]*>/.exec(workbook)?.[0] ?? '';
  const relId = attr(firstSheet, 'r:id');
  const rels = text('xl/_rels/workbook.xml.rels') ?? '';
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)]
    .map((m) => m[0])
    .find((r) => attr(r, 'Id') === relId);
  const target = (rel ? attr(rel, 'Target') : null) ?? 'worksheets/sheet1.xml';
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = text(sheetPath);
  if (!sheet) throw new Error('the workbook has no worksheet');

  const shared = [
    ...(text('xl/sharedStrings.xml') ?? '').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g),
  ].map((m) => textOf(m[1] ?? ''));

  // Which cell styles show a date: style index → number format id → built-in or custom code.
  const styles = text('xl/styles.xml') ?? '';
  const customFormats = new Map(
    [...styles.matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)].map((m) => [
      Number(attr(m[0], 'numFmtId')),
      decodeXml(attr(m[0], 'formatCode') ?? ''),
    ]),
  );
  const cellXfs = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(styles)?.[1] ?? '';
  const dateStyles = [...cellXfs.matchAll(/<(?:\w+:)?xf\b[^>]*>/g)].map((m) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    const custom = customFormats.get(id);
    return BUILT_IN_DATE.has(id) || (custom !== undefined && isDateFormat(custom));
  });

  const rows: string[][] = [];
  for (const rowMatch of sheet.matchAll(
    /<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g,
  )) {
    const row: string[] = [];
    for (const c of (rowMatch[1] ?? '').matchAll(
      /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
    )) {
      const tag = c[1] ?? '';
      const inner = c[2] ?? '';
      const ref = attr(tag, 'r');
      const index = ref ? columnIndex(ref) : row.length;
      const type = attr(tag, 't');
      const raw = /<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/.exec(inner)?.[1];
      let value = '';
      if (type === 's') value = shared[Number(raw)] ?? '';
      else if (type === 'inlineStr') value = textOf(inner);
      else if (type === 'str' || type === 'e') value = decodeXml(raw ?? '');
      else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
      else if (raw !== undefined && raw !== '') {
        const style = Number(attr(tag, 's') ?? 0);
        value = dateStyles[style] ? serialToLocal(Number(raw), date1904) : raw;
      }
      while (row.length < index) row.push('');
      row[index] = value.trim();
    }
    if (row.some((v) => v !== '')) rows.push(row);
  }
  return rows;
}
