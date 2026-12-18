import { describe, expect, it } from 'vitest';
import { gapText } from './clock-gap';

describe('gapText (ADR 0009)', () => {
  it('says seconds under two minutes, then minutes, then hours', () => {
    expect(gapText(90_000)).toBe('90 s');
    expect(gapText(-240_000)).toBe('4 min');
    expect(gapText(5 * 60_000 + 20_000)).toBe('5 min');
    expect(gapText(2 * 3_600_000)).toBe('2 h');
    expect(gapText(-(2 * 3_600_000 + 5 * 60_000))).toBe('2 h 5 min');
  });
});
