'use client';

import { useEffect } from 'react';

/**
 * Marks the page as interactive once React has hydrated (data-hydrated on <html>). Tests wait for
 * it before typing, because text typed into a controlled field before hydration is lost on slower
 * phones (seen on WebKit). Renders nothing.
 */
export function HydrationMark() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
  return null;
}
