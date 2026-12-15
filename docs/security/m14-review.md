# M14 security review

- **Date:** Dec 15, 2026
- **Scope:** the database (RLS, grants, functions, storage), the web app (headers, service-role use, redirects, email links), dependencies, and Supabase's security advisor on the demo database.
- **Result:** two issues found and fixed (sections 2.1 and 2.2), plus one hardening change (2.3). No open findings.

## 1. What was checked, and how it is kept checked

| Check                                                                                                                                                                             | How                                                                    | Result                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------ |
| RLS on every public table                                                                                                                                                         | `200-security.test.sql`, runs in CI on every PR                        | Pass                     |
| No table privileges for anonymous visitors                                                                                                                                        | same                                                                   | Pass, after fix 2.1      |
| No TRUNCATE, TRIGGER or REFERENCES for signed-in users (RLS doesn't cover TRUNCATE)                                                                                               | same                                                                   | Pass, after fix 2.1      |
| Every write grant to signed-in users has an RLS policy for that command                                                                                                           | same                                                                   | Pass                     |
| No security-definer function callable anonymously                                                                                                                                 | same                                                                   | Pass                     |
| Every security-definer function pins `search_path`                                                                                                                                | same                                                                   | Pass                     |
| Every storage bucket is private                                                                                                                                                   | same                                                                   | Pass                     |
| Security headers on every response                                                                                                                                                | `e2e/m14-security.spec.ts`                                             | Pass, after fix 2.2      |
| Release downloads: RLS first, then only files listed in the manifest (no path tricks), audited, 60-second links                                                                   | Code read: `releases/[id]/files/[...path]/route.ts`; e2e in M3 and M12 | Pass                     |
| Service-role client in the web app: used only after a database function, called as the user, has authorised the action (signed upload URLs, release links, sending invite emails) | Code read: all 6 uses                                                  | Pass                     |
| Sign-in links can't redirect to another site                                                                                                                                      | `e2e/auth.spec.ts` ("links never redirect off-site")                   | Pass                     |
| Dependency vulnerabilities                                                                                                                                                        | `pnpm audit` (production and development)                              | No known vulnerabilities |
| Secrets in the repository                                                                                                                                                         | gitleaks in CI on every PR                                             | Pass                     |

## 2. Findings and fixes

### 2.1 M13 storage tables kept default grants, including TRUNCATE (fixed)

- **Problem:** the four tables added in M13 (`retention_policies`, `drive_folders`, `file_copies`, `archive_events`) kept Supabase's default grants to `anon` and `authenticated`. RLS still hid every row, but RLS does not apply to TRUNCATE. So a client could in principle empty the archive log, which the spec requires to be permanent.
- **Fix:** migration `20261215100000_storage_grants` makes these tables read-only to signed-in users and closed to anonymous visitors, like every other table.
- **Regression test:** `200-security.test.sql` checks all of this across the whole schema, so a future table can't repeat the mistake.

### 2.2 No security headers (fixed)

Every response now carries:

- **`Content-Security-Policy`:** `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`
- **`X-Frame-Options: DENY`**
- **`X-Content-Type-Options: nosniff`**
- **`Referrer-Policy: same-origin`:** sign-in links and signed file URLs never leak to another site.
- **`Strict-Transport-Security`**
- **`Permissions-Policy`:** camera only for Fieldbook itself; microphone, location, payment and USB off.

Scripts are not restricted by the CSP yet, because Next.js inline scripts would need a nonce on every request. That's a possible later hardening step, not a known hole.

### 2.3 Email links trusted the Host header (hardened)

- **Before:** sign-in and invite emails built their link from the request's host. Supabase Auth already only redirects to its allow-listed URLs, and Vercel sets the forwarded host itself, so this wasn't exploitable as deployed.
- **Now, as defence in depth:** the app uses a host only if it is local or one Vercel reports for this deployment. Anything else falls back to the production URL. Unit test: `apps/web/lib/origin.test.ts`.

## 3. Supabase security advisor (demo database)

| Advisor finding                                                       | Assessment                                                                                                                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed-in users can call security-definer functions (98)              | By design. Every write goes through these functions, and each checks the caller's role, company and two-step sign-in itself. The pgTAP suites test this per role.       |
| RLS enabled with no policy: `invites`, `job_effects`, `slack_threads` | Intentional. These are worker-only, so no client can read or write them.                                                                                                |
| `public.rls_auto_enable()` callable by `anon`                         | A Supabase platform event-trigger function, not ours. Postgres refuses to run an event-trigger function when called directly, so it does nothing via the API.           |
| Leaked-password protection is off                                     | Not applicable: Fieldbook signs in with magic links and two-step codes, and has no passwords. Rod can turn it on in Supabase Auth settings if passwords are ever added. |

## 4. Not covered here (Gate 2)

These are listed in the spec's Gate 2 and are not part of this review:

- an external penetration test;
- a lawyer's review of the agreement;
- the written audit procedure;
- calibration of the photo checks on real photos.
