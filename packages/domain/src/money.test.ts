import { describe, expect, it } from 'vitest';
import {
  add,
  equals,
  formatMoney,
  money,
  parseMoney,
  percentage,
  proRata,
  subtract,
  sum,
} from './money.js';

describe('money', () => {
  it('adds and subtracts in minor units', () => {
    expect(add(money(150n, 'USD'), money(275n, 'USD'))).toEqual(money(425n, 'USD'));
    expect(subtract(money(150n, 'USD'), money(275n, 'USD'))).toEqual(money(-125n, 'USD'));
  });

  it('never mixes currencies (Fieldbook never converts)', () => {
    expect(() => add(money(1n, 'USD'), money(1n, 'PHP'))).toThrow(/currency mismatch/);
  });

  it('deposit larger than verified earnings leaves a balance owed (QA-040, spec example)', () => {
    const deposit = parseMoney('20000', 'USD');
    const verified = parseMoney('15000', 'USD');
    const balance = subtract(verified, deposit);
    expect(formatMoney(balance)).toBe('-5000.00');
  });

  it('pro-rata rounds once, half-to-even, at the final amount', () => {
    expect(formatMoney(proRata(parseMoney('1000.00', 'USD'), 3n, 4n))).toBe('750.00');
    expect(formatMoney(proRata(parseMoney('100.00', 'USD'), 1n, 3n))).toBe('33.33');
    // 0.05 × 1/2 = 0.025 -> 0.02 (tie to even), not 0.03
    expect(formatMoney(proRata(parseMoney('0.05', 'USD'), 1n, 2n))).toBe('0.02');
    expect(formatMoney(proRata(parseMoney('0.07', 'USD'), 1n, 2n))).toBe('0.04');
  });

  it('percentages use basis points and round half-to-even', () => {
    expect(formatMoney(percentage(parseMoney('20000.00', 'USD'), 2_500n))).toBe('5000.00');
    expect(formatMoney(percentage(money(1n, 'USD'), 5_000n))).toBe('0.00'); // 0.005 -> 0.00
    expect(formatMoney(percentage(money(3n, 'USD'), 5_000n))).toBe('0.02'); // 0.015 -> 0.02
  });

  it('respects each currency’s decimal places (USD 2, JPY 0)', () => {
    expect(parseMoney('1234.5', 'USD')).toEqual(money(123450n, 'USD'));
    expect(parseMoney('1234', 'JPY')).toEqual(money(1234n, 'JPY'));
    expect(formatMoney(money(1234n, 'JPY'))).toBe('1234');
    expect(formatMoney(money(5n, 'USD'))).toBe('0.05');
    expect(() => parseMoney('1.5', 'JPY')).toThrow(/0 decimal places/);
    expect(() => parseMoney('1.234', 'USD')).toThrow(/2 decimal places/);
  });

  it('rejects malformed input', () => {
    for (const bad of ['', 'abc', '1,000.00', '1.2.3', '$5']) {
      expect(() => parseMoney(bad, 'USD')).toThrow(SyntaxError);
    }
  });

  it('round-trips parse and format', () => {
    for (const s of ['0.00', '0.01', '-0.50', '999999999999.99']) {
      expect(formatMoney(parseMoney(s, 'USD'))).toBe(s);
    }
  });

  it('sums and compares', () => {
    const total = sum([money(1n, 'USD'), money(2n, 'USD'), money(3n, 'USD')], 'USD');
    expect(equals(total, money(6n, 'USD'))).toBe(true);
    expect(equals(money(6n, 'USD'), money(6n, 'JPY'))).toBe(false);
  });
});
