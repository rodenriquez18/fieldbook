import { z } from 'zod';
import { divideHalfEven } from './rounding.js';

/**
 * Money: an integer amount in the currency's smallest unit plus an ISO 4217 code
 * (spec: Architecture > design rules "money in integer cents with a currency code";
 * Payments > currency and precision). Fieldbook never converts between currencies.
 */

/** Decimal places per supported currency. Extend deliberately; unknown codes are rejected. */
export const CURRENCY_DECIMALS = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  PHP: 2,
  SGD: 2,
  CNY: 2,
  INR: 2,
  JPY: 0,
  KRW: 0,
} as const;

export type CurrencyCode = keyof typeof CURRENCY_DECIMALS;

export const currencyCodeSchema = z.enum(
  Object.keys(CURRENCY_DECIMALS) as [CurrencyCode, ...CurrencyCode[]],
);

export interface Money {
  readonly minor: bigint;
  readonly currency: CurrencyCode;
}

export function money(minor: bigint, currency: CurrencyCode): Money {
  return { minor, currency };
}

export const ZERO = (currency: CurrencyCode): Money => money(0n, currency);

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new TypeError(`currency mismatch: ${a.currency} vs ${b.currency} (no conversion)`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.minor + b.minor, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.minor - b.minor, a.currency);
}

export function sum(items: readonly Money[], currency: CurrencyCode): Money {
  return items.reduce((acc, m) => add(acc, m), ZERO(currency));
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.minor === b.minor;
}

/**
 * `amount × numerator / denominator`, computed exactly and rounded once, half-to-even.
 * Used for pro-rata partial-data terms (e.g. 3 of 4 observations verified).
 */
export function proRata(amount: Money, numerator: bigint, denominator: bigint): Money {
  if (numerator < 0n || denominator <= 0n) throw new RangeError('invalid pro-rata fraction');
  return money(divideHalfEven(amount.minor * numerator, denominator), amount.currency);
}

/** `amount × basisPoints / 10 000`, rounded once, half-to-even (10 000 bp = 100 %). */
export function percentage(amount: Money, basisPoints: bigint): Money {
  if (basisPoints < 0n) throw new RangeError('negative percentage');
  return money(divideHalfEven(amount.minor * basisPoints, 10_000n), amount.currency);
}

/** Parse a decimal string ("1000.50") into minor units, refusing excess precision. */
export function parseMoney(input: string, currency: CurrencyCode): Money {
  const decimals = CURRENCY_DECIMALS[currency];
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(input.trim());
  if (!match) throw new SyntaxError(`not a decimal amount: ${JSON.stringify(input)}`);
  const [, sign, whole = '0', frac = ''] = match;
  if (frac.length > decimals) {
    throw new RangeError(`${currency} allows ${decimals} decimal places; got ${frac.length}`);
  }
  const minor = BigInt(whole + frac.padEnd(decimals, '0'));
  return money(sign ? -minor : minor, currency);
}

/** Format minor units as a plain decimal string with the currency's decimal places. */
export function formatMoney(m: Money): string {
  const decimals = CURRENCY_DECIMALS[m.currency];
  const negative = m.minor < 0n;
  const digits = (negative ? -m.minor : m.minor).toString().padStart(decimals + 1, '0');
  const whole = decimals === 0 ? digits : digits.slice(0, -decimals);
  const frac = decimals === 0 ? '' : `.${digits.slice(-decimals)}`;
  return `${negative ? '-' : ''}${whole}${frac}`;
}
