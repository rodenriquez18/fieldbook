import { describe, expect, it } from 'vitest';
import { parseInstrumentFile, readTime, splitRows, type Mapping } from './instrument.js';

const mapping: Mapping = {
  time_column: 'Time',
  columns: [
    { column: 'Temp (C)', variable_key: 'temp' },
    { column: 'Speed', variable_key: 'speed' },
  ],
};

describe('instrument files (QA-028)', () => {
  it('reports the columns when the instrument has no mapping yet', () => {
    const out = parseInstrumentFile('Time,Temp (C),Speed\n2026-12-14 08:00,25,300\n', null, 'UTC');
    expect(out).toEqual({ status: 'needs_mapping', columns: ['Time', 'Temp (C)', 'Speed'] });
  });

  it('reads mapped columns into timestamped readings, keeping a spike', () => {
    const csv = [
      '# Mixer M-200 export',
      'Time,Temp (C),Speed',
      '2026-12-14T08:00:00Z,25,300',
      '2026-12-14T08:05:00Z,85,',
      '2026-12-14T08:10:00Z,60,310',
    ].join('\r\n');
    expect(parseInstrumentFile(csv, mapping, 'UTC')).toEqual({
      status: 'parsed',
      series: [
        {
          variable_key: 'temp',
          readings: [
            ['2026-12-14T08:00:00.000Z', 25],
            ['2026-12-14T08:05:00.000Z', 85],
            ['2026-12-14T08:10:00.000Z', 60],
          ],
        },
        {
          variable_key: 'speed',
          readings: [
            ['2026-12-14T08:00:00.000Z', 300],
            ['2026-12-14T08:10:00.000Z', 310],
          ],
        },
      ],
    });
  });

  it('handles semicolons, tabs and quoted headers', () => {
    expect(splitRows('"Time";"Temp (C)"\n"2026-12-14 08:00";"25"')).toEqual([
      ['Time', 'Temp (C)'],
      ['2026-12-14 08:00', '25'],
    ]);
    expect(splitRows('Time\tTemp\n1\t2\n')).toEqual([
      ['Time', 'Temp'],
      ['1', '2'],
    ]);
  });

  it('reads times without an offset in the company time zone, across daylight saving', () => {
    expect(readTime('2026-12-14 08:00:00', 'Asia/Manila')).toBe('2026-12-14T00:00:00.000Z');
    expect(readTime('2026-03-07 08:00', 'America/New_York')).toBe('2026-03-07T13:00:00.000Z');
    expect(readTime('2026-03-09 08:00', 'America/New_York')).toBe('2026-03-09T12:00:00.000Z');
    expect(readTime('2026-12-14T08:00:00+02:00', 'Asia/Manila')).toBe('2026-12-14T06:00:00.000Z');
    expect(readTime('yesterday', 'UTC')).toBeNull();
  });

  it('fails with a clear reason for a missing column, a bad time or a bad number', () => {
    expect(parseInstrumentFile('Time,Temp\n2026-12-14 08:00,25', mapping, 'UTC')).toEqual({
      status: 'failed',
      detail: 'Column "Temp (C)", "Speed" not found; the file has Time, Temp',
    });
    expect(parseInstrumentFile('Time,Temp (C),Speed\nnoon,25,1', mapping, 'UTC')).toMatchObject({
      status: 'failed',
      detail: 'Row 2: time "noon" could not be read',
    });
    expect(
      parseInstrumentFile('Time,Temp (C),Speed\n2026-12-14 08:00,hot,1', mapping, 'UTC'),
    ).toMatchObject({ status: 'failed', detail: 'Row 2: "hot" is not a number' });
    expect(parseInstrumentFile('Time,Temp (C)\n', mapping, 'UTC')).toMatchObject({
      status: 'failed',
    });
  });
});
