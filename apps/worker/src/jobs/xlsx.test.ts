import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseInstrumentBytes } from './instrument.js';
import { isDateFormat, looksLikeZip, readXlsxRows, serialToLocal, XLSX_MIME } from './xlsx.js';

/**
 * Excel instrument exports (spec: Measurements and instrument data). `logger.xlsx` is a SYNTHETIC
 * mixer log saved by a spreadsheet library the way Excel saves it (deflate, inline strings, a date
 * format on the time column, a second sheet that must be ignored). The hand-built workbooks cover
 * what that file doesn't: shared strings, rich text, the 1904 date system, a custom date format,
 * stored (uncompressed) entries, gaps between cells and broken files.
 */

const logger = new Uint8Array(readFileSync(new URL('./__fixtures__/logger.xlsx', import.meta.url)));

/** A minimal zip writer: stored or deflated entries, enough to build test workbooks. */
function zip(entries: Record<string, string>, deflate = false): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(entries)) {
    const raw = Buffer.from(body, 'utf8');
    const data = deflate ? deflateRawSync(raw) : raw;
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += local.length + n.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, dir, end]));
}

function workbook(opts: { date1904?: boolean; sheet: string; deflate?: boolean }) {
  return zip(
    {
      'xl/workbook.xml': `<workbook xmlns:r="r"><workbookPr${opts.date1904 ? ' date1904="1"' : ''}/><sheets><sheet name="Data" sheetId="7" r:id="rId3"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId3" Target="worksheets/data.xml"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst><si><t>Time</t></si><si><r><t>Temp</t></r><r><t xml:space="preserve"> &amp; °C</t></r></si><si><t>ok</t></si></sst>',
      'xl/styles.xml':
        '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy\\ hh:mm"/><numFmt numFmtId="171" formatCode="0.00&quot; h&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>',
      'xl/worksheets/data.xml': `<worksheet><sheetData>${opts.sheet}</sheetData></worksheet>`,
    },
    opts.deflate,
  );
}

describe('readXlsxRows', () => {
  it('reads the first sheet of a real workbook, with dates as local time', () => {
    expect(looksLikeZip(logger)).toBe(true);
    const rows = readXlsxRows(logger);
    expect(rows[0]).toEqual(['Time', 'Temp (°C)', 'Speed (rpm)', 'Note']);
    expect(rows[1]).toEqual(['2026-12-14 08:00:00', '24.5', '800', 'start']);
    expect(rows[3]).toEqual(['2026-12-14 08:02:00', '85', '820', 'spike & check']);
    // An empty cell keeps its place.
    expect(rows[4]).toEqual(['2026-12-14 08:03:00', '', '810']);
    expect(rows).toHaveLength(6);
    expect(rows.flat()).not.toContain('not');
  });

  it('reads shared and rich strings, the 1904 system, custom formats and gaps', () => {
    for (const deflate of [false, true]) {
      const bytes = workbook({
        date1904: true,
        deflate,
        sheet:
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
          '<row r="2"/>' +
          '<row r="3"><c r="A3" s="1"><v>44000.5</v></c><c r="B3" s="2"><v>61.25</v></c><c r="C3" t="b"><v>1</v></c><c r="D3" t="str"><v>a&lt;b</v></c></row>',
      });
      expect(readXlsxRows(bytes)).toEqual([
        ['Time', 'Temp & °C', '', 'ok'],
        // 1904 system: serial 44000.5 is 2024-06-19 12:00; "0.00 h" is a number, not a time.
        ['2024-06-19 12:00:00', '61.25', 'TRUE', 'a<b'],
      ]);
    }
  });

  it('tells date formats from number formats', () => {
    expect(isDateFormat('dd/mm/yyyy\\ hh:mm')).toBe(true);
    expect(isDateFormat('[h]:mm:ss')).toBe(true);
    expect(isDateFormat('0.00" h"')).toBe(false);
    expect(isDateFormat('[Red]#,##0.00')).toBe(false);
    expect(serialToLocal(46370.5)).toBe('2026-12-14 12:00:00');
  });

  it('refuses files that are not workbooks', () => {
    expect(() => readXlsxRows(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toThrow(/zip/);
    expect(() => readXlsxRows(zip({ 'a.txt': 'x' }))).toThrow(/not an Excel workbook/);
  });
});

describe('parseInstrumentBytes with Excel', () => {
  const mapping = {
    time_column: 'Time',
    columns: [
      { column: 'Temp (°C)', variable_key: 'cure_temperature' },
      { column: 'Speed (rpm)', variable_key: 'mixer_speed' },
    ],
  };

  it('asks for a mapping with the workbook columns, then reads the series', () => {
    expect(parseInstrumentBytes(logger, XLSX_MIME, null, 'Asia/Manila')).toEqual({
      status: 'needs_mapping',
      columns: ['Time', 'Temp (°C)', 'Speed (rpm)', 'Note'],
    });
    const parsed = parseInstrumentBytes(logger, XLSX_MIME, mapping, 'Asia/Manila');
    expect(parsed.status).toBe('parsed');
    if (parsed.status !== 'parsed') return;
    const temp = parsed.series.find((s) => s.variable_key === 'cure_temperature');
    // Local 08:00 in Manila (UTC+8) is 00:00 UTC; the spike survives; the empty cell is skipped.
    expect(temp?.readings[0]).toEqual(['2026-12-14T00:00:00.000Z', 24.5]);
    expect(temp?.readings.map((r) => r[1])).toEqual([24.5, 60.2, 85, 61]);
    expect(parsed.series.find((s) => s.variable_key === 'mixer_speed')?.readings).toHaveLength(5);
  });

  it('recognises a workbook sent without its type, and reports a broken one', () => {
    expect(parseInstrumentBytes(logger, '', null, 'UTC').status).toBe('needs_mapping');
    const broken = parseInstrumentBytes(
      new Uint8Array([0x50, 0x4b, 3, 4, 1]),
      XLSX_MIME,
      null,
      'UTC',
    );
    expect(broken).toMatchObject({ status: 'failed' });
    if (broken.status === 'failed') expect(broken.detail).toMatch(/Excel file could not be read/);
  });

  it('still reads CSV as before', () => {
    const csv = new TextEncoder().encode('Time,Temp (°C)\n2026-12-14 08:00,25\n');
    expect(parseInstrumentBytes(csv, 'text/csv', null, 'UTC')).toEqual({
      status: 'needs_mapping',
      columns: ['Time', 'Temp (°C)'],
    });
  });
});
