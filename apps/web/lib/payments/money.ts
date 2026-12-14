import type { Tone } from '@/lib/status';

/** Minor units to a display amount in the currency's own decimals ("USD 1,500.00"; JPY has none). */
export function formatMoney(minor: number, currency: string): string {
  const f = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  });
  const digits = f.resolvedOptions().maximumFractionDigits ?? 2;
  return f.format(minor / 10 ** digits);
}

export const PAYMENT_TONE: Record<string, Tone> = {
  awaiting_second_approval: 'warn',
  approved: 'info',
  released: 'info',
  confirmed: 'ok',
  disputed: 'bad',
};
