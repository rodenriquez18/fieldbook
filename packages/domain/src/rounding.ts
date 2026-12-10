/**
 * Exact integer arithmetic for money (spec: Payments > financial edge cases).
 * Amounts are integers in the currency's smallest unit. Pro-rata and percentage amounts are
 * computed exactly as a fraction and rounded once, half-to-even, at the final payable amount.
 */

/** Round numerator / denominator to the nearest integer, ties to even. Exact for any bigint. */
export function divideHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('division by zero');
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const negative = numerator < 0n;
  const n = negative ? -numerator : numerator;
  let q = n / denominator;
  const twiceRemainder = (n % denominator) * 2n;
  if (twiceRemainder > denominator || (twiceRemainder === denominator && q % 2n === 1n)) {
    q += 1n;
  }
  return negative ? -q : q;
}
