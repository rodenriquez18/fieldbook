import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Links don't prefetch in the background (cost: every prefetch is a server run with its own access
 * checks and database queries; a page view used to start about nine of them). Pages render fast in
 * the database's region, and the navigation bar shows progress on tap. Every <Link> must say so.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === 'node_modules' || name.startsWith('.')) return [];
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });
}

describe('links', () => {
  it('every <Link> turns off background prefetching', () => {
    const root = join(__dirname, '..');
    const offenders = [join(root, 'app'), join(root, 'components')]
      .flatMap(files)
      .flatMap((f) =>
        [...readFileSync(f, 'utf8').matchAll(/<Link\b[^>]*>/g)]
          .filter((m) => !/\bprefetch=/.test(m[0]))
          .map((m) => `${f.slice(root.length + 1)}: ${m[0].slice(0, 60)}`),
      );
    expect(offenders).toEqual([]);
  });
});
