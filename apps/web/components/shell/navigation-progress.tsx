'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * A thin bar at the top of the screen from the moment a link is tapped until the next page is
 * shown, so the app never looks frozen while the server prepares a page (pages render completely on
 * the server; see decision 0005). Decorative only: the new page's title is what assistive
 * technology announces.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [active, setActive] = useState(false);

  // The new page is shown: done.
  useEffect(() => setActive(false), [pathname, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (or an in-page anchor): nothing to wait for.
      if (url.pathname === window.location.pathname && url.search === window.location.search)
        return;
      // Files served by route handlers (labels, PDFs, downloads) don't change the page.
      if (/\/(labels|pdf|files|proof|log)(\/|$)/.test(url.pathname)) return;
      setActive(true);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Never stuck: give up after 20 seconds (the error page takes over if the server failed).
  useEffect(() => {
    if (!active) return;
    const t = window.setTimeout(() => setActive(false), 20_000);
    return () => window.clearTimeout(t);
  }, [active]);

  return (
    <div
      aria-hidden="true"
      data-testid="navigation-progress"
      data-active={active ? 'true' : 'false'}
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 overflow-hidden print:hidden"
    >
      <div
        className={
          active
            ? 'h-full w-4/5 bg-accent transition-[width] duration-[8000ms] ease-out'
            : 'h-full w-0 bg-accent transition-none'
        }
        style={active ? undefined : { opacity: 0 }}
      />
    </div>
  );
}
