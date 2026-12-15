# 0005: Loading states without streaming

- **Status:** Proposed. Option A is in place; Rod to confirm.
- **Spec:** Interface design: "Every screen has designed empty, loading (skeleton), error and offline states."

## What happened

Route-level skeletons (Next.js `loading.tsx`) make pages stream: the server sends the skeleton
first and the rest later. In tests this broke four things:

1. **QA-001.** A record that is missing or belongs to someone else answered HTTP 200 instead of
   404, because the status code is sent before the page knows.
2. **QA-003.** A disabled member's redirect lost its "Your access has been turned off" message on
   WebKit.
3. **Page titles** arrived after the first paint, so axe reported a missing `<title>` (WCAG 2.4.2).
4. **The scan page never finished loading** on WebKit, which hung the evidence and vertical-slice
   tests.

## Options

- **A (recommended, in place):** No route-level skeletons. Pages render completely on the server,
  so 404s, sign-out redirects and titles are exact. Every screen keeps its designed empty, error
  (`error.tsx`, with retry), not-found and offline states. Lists are paged (50 rows), so pages
  stay quick.
- **B:** Keep skeletons and move every access check (sign-in, membership, record ownership) out of
  the pages into the request proxy and layouts, so nothing that changes the status code happens
  while streaming. This is a large change across every page, with a risk of new access bugs.
- **C:** Skeletons only inside client components that fetch after load. None do today.

## Consequence

The spec's "loading (skeleton)" state isn't shown as a separate screen. While a page loads, the
previous page stays on screen until the new one is ready, which is the browser's normal behaviour.
