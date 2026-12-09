# Fieldbook engineering guide

How Fieldbook is built: stack, repo layout, workflow, testing and reporting. The spec's "Architecture", "Data model", "Security", "Testing and QA" and "Build plan" sections are the requirements. This file explains how to work.

---

## 1. Stack

Use current stable versions; pin exact versions in the lockfile.

| Layer | Choice | Notes |
| --- | --- | --- |
| Monorepo | pnpm workspaces | One repo: web app, worker, shared domain package, database |
| Web | Next.js (App Router), React, TypeScript `strict: true` (plus `noUncheckedIndexedAccess`) | Deployed on Vercel; Server Components by default; `"use client"` only where needed |
| Styling | Tailwind CSS + shadcn/ui (Radix), restyled with tokens from `design.md` | Never ship default shadcn styling |
| Validation | Zod schemas in `packages/domain`, shared by browser, server and worker | One source of truth for rules |
| Database | Supabase Postgres, migrations via the Supabase CLI | Row-level security on **every** table; no dashboard edits |
| DB tests | pgTAP via `supabase test db` | Access-rule (RLS) tests per role are mandatory |
| Auth | Supabase Auth: invite-only, magic link; MFA (TOTP) for admins and payment approvers | Public sign-up disabled |
| Files | Supabase Storage private buckets; signed **upload** URLs from the server; direct, resumable uploads from the browser | Vercel functions reject bodies over 4.5 MB, so files never pass through them |
| Jobs | Postgres-backed queue in Supabase (decide pgmq/Supabase Queues vs a `jobs` table with `FOR UPDATE SKIP LOCKED`, and record an ADR) | Idempotency key, retries with backoff, timeout, max attempts, dead letter, manual retry |
| Worker | Node.js service in a Docker container, hosted outside Vercel (host TBD, needs an ADR); ffmpeg and image tools | Media derivatives, Claude reviews, video frames, instrument parsing, Drive copy, dataset builds |
| AI | Claude API (vision) for **advisory** evidence flags only | Store model, model version and prompt version with each result |
| Notifications | Slack app (bot token, post-only scopes) via worker jobs; transactional email for manufacturers | Codes plus login links only; idempotent; never blocks work |
| Drive | Google Drive API, service account, **Shared Drive** (service accounts have no own storage) | A verified copy, never the source of truth |
| i18n | next-intl; all strings externalised | English first |
| Unit tests | Vitest | Domain logic, validation, money, scheduling |
| E2E | Playwright: Desktop Chromium, Pixel 7 (Chromium, fake camera), iPhone 14 (WebKit), iPad (WebKit) | Plus axe accessibility checks and screenshots at 375/768/1280 |
| Monitoring | Sentry (web and worker) | No personal data in error payloads |
| CI | GitHub Actions | Required checks on main |

Adding any dependency beyond this list counts as a "big change": present lettered options to Rod first.

---

## 2. Repository layout

```
fieldbook/
├─ CLAUDE.md                     # always-loaded rules (points to the skill)
├─ .claude/skills/fieldbook/     # this skill (context, spec, design, engineering, milestones)
├─ apps/
│  ├─ web/                       # Next.js app
│  │  ├─ app/                    # routes: (operator) phone-first, (staff) desktop-first
│  │  ├─ components/             # UI built on restyled shadcn primitives
│  │  ├─ lib/                    # server actions, supabase clients, auth helpers
│  │  └─ messages/               # next-intl strings
│  └─ worker/                    # job runner (Dockerfile)
├─ packages/
│  ├─ domain/                    # Zod schemas, types, pure business logic (statuses, money, scheduling, IDs)
│  └─ config/                    # shared eslint/tsconfig/prettier
├─ supabase/
│  ├─ migrations/                # timestamped SQL, the only way the schema changes
│  ├─ tests/                     # pgTAP: RLS per role, constraints, append-only guarantees
│  └─ seed/                      # demo seed for synthetic Program 000 only
├─ e2e/                          # Playwright specs, named by QA id (qa-001-cross-tenant.spec.ts)
├─ docs/
│  ├─ spec/                      # copy of spec-v3.2.md (read-only reference)
│  ├─ decisions/                 # ADRs: 0001-stack.md, 0002-job-queue.md...
│  ├─ test-matrix.md             # QA-001..QA-069 → test file → status (passing/failing/not yet)
│  └─ reports/                   # milestone reports (M0-A.md, M1.md...)
└─ .github/
   ├─ workflows/ci.yml
   ├─ pull_request_template.md
   └─ ISSUE_TEMPLATE/
```

Put business rules (status transitions, payability, money arithmetic, due-date maths, sample ID format) in `packages/domain` as pure, unit-tested functions. Enforce the critical ones **again** in the database (constraints, triggers, RLS), because the server and the database both have to say no.

---

## 3. Workflow

### Branches, commits and PRs
- `main` is protected: no direct pushes. All work goes on branches named `m1/rls-baseline`, `m3/sample-labels`, `fix/...`.
- One feature or fix per PR. Keep it small enough to review in about 15 minutes.
- Use conventional commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`, `db:`).
- Each PR is linked to its GitHub issue and lists the spec sections and QA IDs it covers.
- CI must be green before asking for review. Rod reviews and merges.

### PR template (`.github/pull_request_template.md`)
```
## What and why
## Spec sections implemented
## Acceptance tests covered (QA-xxx) and edge cases (EC-xx)
## Database changes (migrations, RLS, constraints)
## Screenshots (375 / 768 / 1280) - UI changes only
## Test results (paste actual command output summary)
## Risks / follow-ups
## Checklists
- [ ] Spec followed; any divergence approved and recorded in docs/decisions
- [ ] RLS tests for every new table, per role
- [ ] No secrets, keys or personal data in code, logs or fixtures
- [ ] Tests added for happy path AND negative/security cases
- [ ] Design checklist from design.md (UI only)
```

### Working agreement with Rod
1. **Investigate before fixing.** Reproduce the issue, find the root cause, explain it, then fix it with a regression test.
2. **Lettered options before big changes.** Schema shape, new dependency, architecture, anything hard to undo: give options A/B/C with trade-offs and a recommendation, then wait.
3. **Ask, don't invent.** Missing business facts (M0-B) are questions for Rod, never assumptions.
4. **Spec divergence:** stop and raise it. If approved, write `docs/decisions/NNNN-*.md` and include it in the milestone report so Rod can update the master spec (which lives as a Claude Doc).
5. **Never mark work done without evidence.** "Done" means merged, with CI green and the relevant tests passing.

---

## 4. Testing

| Level | Tool | Must cover |
| --- | --- | --- |
| Unit | Vitest | Status machines, payability and export rules, money (integer minor units, half-even rounding), due dates across time zones and DST, sample ID generation, unit conversion, design warnings |
| Database | pgTAP | RLS per role (admin, designer, reviewer, expert, approver, company owner, supervisor, operator, anonymous); cross-tenant denial; confidential tables unreadable by manufacturers; append-only tables refuse UPDATE/DELETE; constraints (earnings ceiling, idempotency keys, locked versions, synthetic isolation) |
| Integration | Vitest against local Supabase | Server actions end to end: submit → schedule → review → ledger |
| E2E | Playwright on the 4-device matrix | Every acceptance test with a UI, named by QA id; axe on every page; screenshots at 3 widths |
| Worker | Vitest plus a local queue | Retries, idempotency (QA-046), timeouts, dead letter |

- Seed data for tests is synthetic and deterministic. Never use real company or manufacturer names in fixtures.
- Camera tests: Chromium with `--use-fake-device-for-media-stream` and `--use-file-for-fake-video-capture` (good, dark, bright, blurry, label-visible clips). WebKit tests the file-picker fallback.
- Keep `docs/test-matrix.md` current: every QA id (QA-001..QA-069), its test file and its last actual result. A test that isn't written yet is listed as "not yet", never as passing.

### Release gates (from the spec)
- **Gate 1, demo-ready:** all automated tests green; QA-001..QA-005 and the full demo script pass on all 4 devices plus a real phone.
- **Gate 2, pilot-ready:** all 69 acceptance tests pass; real-device testing; lawyer-reviewed agreement and data rights; audit procedure; thresholds calibrated; M0-B complete.
- **Gate 3, production:** a completed and reviewed pilot with one manufacturer, and no open critical bugs.

---

## 5. Security rules (summary; see the spec's Security section)

- RLS on every table, enabled in the same migration that creates it. A table without RLS tests doesn't merge.
- Manufacturers can never read: other organisations, `program_confidential`, `model_predictions`, buyer data, prices, other companies' rates.
- Every request checks that the membership is active (disabled users are cut off immediately).
- The service-role key is used only in the worker and specific server routes, each with explicit authorisation checks and tests.
- Signed URLs are short-lived and issued only after an access check. Storage paths are random and never guessable.
- Slack: the bot token lives only in the worker; messages never include evidence, measurements, objectives, rates or personal data; no approval endpoint is reachable from Slack.
- Secrets go only in Vercel or worker environment variables. Commit `.env.example` with names only. Run secret scanning in CI.
- Separate Supabase projects for **demo** (synthetic only), **staging** and **production**. Keys are never shared or reused.

---

## 6. Milestone report format

When a milestone completes, write `docs/reports/<milestone>.md` and summarise it to Rod:

1. **What was implemented** (link the PRs)
2. **Files and database migrations** created or modified
3. **Acceptance tests executed** (QA ids)
4. **Actual test results**: commands run and pass/fail counts (paste the summary output)
5. **Known issues and limitations**
6. **Remaining dependencies** (especially M0-B items waiting on people)
7. **Recommended next milestone**

Never claim a feature is complete, tested or production-ready without that evidence.
