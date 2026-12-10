import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('keeps a text colour and a text size from the custom scale together', () => {
    expect(cn('text-on-accent', 'text-body')).toBe('text-on-accent text-body');
    expect(cn('text-ink-muted', 'text-dense')).toBe('text-ink-muted text-dense');
  });
  it('still resolves real conflicts', () => {
    expect(cn('text-body', 'text-dense')).toBe('text-dense');
    expect(cn('text-ink', 'text-bad')).toBe('text-bad');
  });
});
