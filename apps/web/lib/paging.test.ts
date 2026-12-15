import { describe, expect, it } from 'vitest';
import { pageFrom } from './paging';

describe('pageFrom', () => {
  it('reads a positive whole page number', () => {
    expect(pageFrom('3')).toBe(3);
    expect(pageFrom(['2', '9'])).toBe(2);
  });

  it('falls back to page 1 for anything else', () => {
    for (const raw of [undefined, '', '0', '-1', '1.5', 'abc', '1e400', '9007199254740993'])
      expect(pageFrom(raw), String(raw)).toBe(1);
  });
});
