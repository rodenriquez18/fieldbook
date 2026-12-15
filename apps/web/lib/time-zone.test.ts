import { describe, expect, it } from 'vitest';
import { isValidTimeZone, pickTimeZone } from './time-zone';

describe('display time zone', () => {
  it('accepts IANA zones and rejects anything else', () => {
    expect(isValidTimeZone('Asia/Manila')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(null)).toBe(false);
  });

  it("prefers the manufacturer's zone, then any organisation, then UTC", () => {
    expect(
      pickTimeZone([
        { kind: 'datafield', time_zone: 'America/New_York' },
        { kind: 'manufacturer', time_zone: 'Asia/Manila' },
      ]),
    ).toBe('Asia/Manila');
    expect(pickTimeZone([{ kind: 'datafield', time_zone: 'Europe/London' }])).toBe('Europe/London');
    expect(pickTimeZone([{ kind: 'manufacturer', time_zone: 'bad/zone' }])).toBe('UTC');
    expect(pickTimeZone([])).toBe('UTC');
  });
});
