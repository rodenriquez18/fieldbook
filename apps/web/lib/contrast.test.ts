import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Recomputes WCAG contrast for every text/background pair from app/globals.css (ADR 0004), so a
 * token edit can't silently break it. AA (4.5) everywhere; AAA (7) for operator-screen pairs;
 * 3:1 for input borders (WCAG 1.4.11).
 */
const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const root = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
const tokens = Object.fromEntries(
  [...root.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]),
);

function token(name: string): string {
  const hex = tokens[name];
  if (!hex) throw new Error(`token --${name} not found in globals.css`);
  return hex;
}
function luminance(hex: string): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const la = luminance(token(a));
  const lb = luminance(token(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const AAA: [string, string][] = [
  ['ink', 'paper'],
  ['ink', 'surface'],
  ['ink', 'surface-sunken'],
  ['ink', 'accent-tint'],
  ['ink-muted', 'paper'],
  ['ink-muted', 'surface'],
  ['ink-muted', 'surface-sunken'],
  ['accent', 'paper'],
  ['accent', 'surface'],
  ['on-accent', 'accent'],
  ['ok', 'ok-tint'],
  ['warn', 'warn-tint'],
  ['bad', 'bad-tint'],
  ['info', 'info-tint'],
  ['synthetic', 'synthetic-tint'],
];
const AA: [string, string][] = [
  ['ink-faint', 'paper'],
  ['ink-faint', 'surface'],
  ['ink-faint', 'surface-sunken'],
];

describe('design token contrast (ADR 0004)', () => {
  it('found the tokens in globals.css', () => {
    expect(Object.keys(tokens).length).toBeGreaterThanOrEqual(22);
  });
  it.each(AAA)('%s on %s meets AAA (7:1)', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(7);
  });
  it.each(AA)('%s on %s meets AA (4.5:1)', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('input borders meet 3:1 against paper and surface', () => {
    expect(ratio('rule-strong', 'paper')).toBeGreaterThanOrEqual(3);
    expect(ratio('rule-strong', 'surface')).toBeGreaterThanOrEqual(3);
  });
});
