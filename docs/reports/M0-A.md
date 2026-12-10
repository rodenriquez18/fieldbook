# M0-A report: technical prerequisites

- **Date:** Dec 10, 2026
- **Status: not complete.** All eight M0-A issues are implemented as PRs #51-#58 (this report is
  #59), and CI is green on GitHub for every PR that carries the workflow. One exit criterion still
  needs Rod: the hosted environments.

## Exit criteria (spec: Build plan, M0-A)

| Criterion                      | Status               | Evidence                                                                                                                                                                                                                                            |
| ------------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosts chosen                   | Done                 | ADR 0002 (jobs table), ADR 0003 (Railway, same region as Supabase), docs/environments.md (Vercel project `fieldbook` = demo)                                                                                                                        |
| Environments created           | **Partly**           | Demo created: Supabase `zgaymjcxizjlhbjmwktp` (Tokyo, kept by Rod's decision Dec 10) and Vercel project `fieldbook` with demo variables (set by Rod; not visible to Claude Code's Vercel connector). Staging and production later. Railway deferred |
| Program 000 defined            | Done, pending review | docs/program-000.md; demo choices and the control condition are listed for Rod                                                                                                                                                                      |
| CI green on the empty skeleton | Done                 | GitHub Actions, Dec 10, 2026: all 6 jobs green on all 7 runs (section 4)                                                                                                                                                                            |

## 1. What was implemented

Eight stacked PRs, one per M0-A issue, plus this report. Each targets the previous one; merge in
order.

| PR  | Branch                   | Issue                     |
| --- | ------------------------ | ------------------------- |
| #51 | `m0a/monorepo-bootstrap` | #1 Bootstrap the monorepo |
| #52 | `m0a/test-tooling`       | #2 Test tooling           |
| #53 | `m0a/ci`                 | #3 CI pipeline            |
| #54 | `m0a/repo-governance`    | #4 Repo governance        |
| #55 | `m0a/environments`       | #5 Environments           |
| #56 | `m0a/adrs`               | #6 ADRs 0001-0004         |
| #57 | `m0a/program-000`        | #7 Program 000 definition |
| #58 | `m0a/test-matrix`        | #8 Test matrix            |
| #59 | `m0a/report`             | (this report)             |

GitHub setup, through the REST API: 17 labels, 17 milestones (M0-A, M0-B, M1-M15) and 50 issues:
M0-A 8, M1 6, M2 6, M3 9, epics M4-M15 12, and M0-B 9 (labelled `blocked:m0-b`, assigned to Rod).

## 2. Files and database migrations

- **No migrations** (the schema starts in M1).
- Workspace: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`, `.nvmrc`,
  `.editorconfig`, `.gitignore`, `.dockerignore`, `.prettierignore`, `tsconfig.json`,
  `eslint.config.mjs`, `prettier.config.mjs`, `vitest.config.ts`, `playwright.config.ts`,
  `README.md`, `CLAUDE.md` (Commands section filled in).
- `packages/config`, `packages/domain` (`APP_ENV` parsing, spec version), `apps/web` (placeholder
  page), `apps/worker` (entry point and Dockerfile).
- `supabase/config.jsonc` (sign-ups off, TOTP on), `supabase/tests/database/000-smoke.test.sql`.
- `e2e/smoke.spec.ts`, `e2e/support/a11y.ts`, `e2e/support/screenshots.ts`.
- `.github/workflows/ci.yml`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/*`,
  `.github/CODEOWNERS` (`@rodenriquez18`).
- `docs/spec/`, `docs/branch-protection.md`, `docs/environments.md`, `.env.example`,
  `docs/decisions/0001`-`0004`, `docs/program-000.md`, `docs/test-matrix.md`.
- `scripts/check-spec-copy.mjs`, `scripts/generate-test-matrix.mjs`.

## 3. Acceptance tests executed

None: M0-A has no QA ids. All 69 are "not yet" in docs/test-matrix.md. The tests below prove the
tooling works, including that each guard can fail:

- pgTAP: every public table has RLS; no public table is readable by anon without a policy.
  Proven to fail on a probe table without RLS, then pass once it was dropped.
- axe helper: proven to fail on a probe page (contrast, title, unlabelled input).
- gitleaks: proven to flag a fake Slack token.
- Test matrix check: proven to fail on a hand-edited scenario, and to keep Test file and Status
  on regeneration.

## 4. Actual test results

### GitHub Actions (Dec 10, 2026)

| Run         | Branch (PR)                 | Result  |
| ----------- | --------------------------- | ------- |
| 48598628046 | `m0a/ci` (#53)              | success |
| 48598634469 | `m0a/repo-governance` (#54) | success |
| 48598641159 | `m0a/environments` (#55)    | success |
| 48598651280 | `m0a/adrs` (#56)            | success |
| 48598659022 | `m0a/program-000` (#57)     | success |
| 48598664954 | `m0a/test-matrix` (#58)     | success |
| 48598675050 | `m0a/report` (#59)          | success |

Jobs in every run, all success: `checks (typecheck, lint, unit, build)`, `db (pgTAP)`,
`e2e (chromium)`, `e2e (webkit)`, `secrets (gitleaks)`, `worker image (docker build)`. This covers
WebKit (iPhone 14, iPad) and the committed Dockerfile, neither of which could run locally.
PRs #51 and #52 have no CI run, because the workflow arrives in #53.

### Local (Dec 9, 2026)

Each CI step run separately, recording its own exit code:

```
### typecheck exit=0
### lint exit=0          (eslint . --max-warnings=0)
### format exit=0        (All matched files use Prettier code style!)
 Test Files  2 passed (2)
      Tests  11 passed (11)
### unit exit=0
### build exit=0         (domain, worker, web: Next.js 16.5.1, 2 static routes)
### spec-copy exit=0
docs/test-matrix.md is up to date (69 QA ids)
Files=1, Tests=3 ... Result: PASS
### db exit=0
  2 passed               (e2e: desktop-chromium, pixel-7)
### e2e exit=0
### OVERALL fail=0
gitleaks: 10 commits scanned, no leaks found
```

## 5. Known issues and limitations

1. **Stacked PRs and squash merges.** After each squash merge, the next PR may need a rebase onto
   `main`; Claude Code does that on request. Issues #1-#8 are closed by hand as their PR reaches
   `main`, because GitHub only auto-closes issues from the default branch.
2. **ffmpeg is not in the worker image yet.** It's added in M7 with the job that uses it.
3. **ESLint 9 and TypeScript 6** instead of the newest majors (ADR 0001: ecosystem support).
4. **ADR 0004 found contrast failures in design.md's tokens** (`--ink-faint` fails AA; input
   borders below 3:1; several operator pairs below AAA). Options are in the ADR.
5. **Repository settings can't be changed from this session** (rulesets, merge options and Projects
   are blocked for Claude Code's GitHub connection), so Rod sets them in GitHub.

## 6. Remaining dependencies

From Rod (technical):

- Supabase staging project (and production, later).
- Railway is deferred: not needed until a hosted worker is (the M3 demo at the latest).
- Branch protection: the `main` ruleset (Rod, in GitHub settings), with the required checks added once #53 is in `main`. The Project board is skipped for now.
- ADR 0004: option A, B or C.
- Program 000: the control condition and the marked demo choices; how a run is Verified before
  its 30-day schedule completes.

M0-B (Rod's track, issues #42-#50): Sam's protocol; Ben's buyer format and contracting entity;
expert reviewer; legal reviewer; first manufacturer; prospective buyer; Shared Drive and service
account; finance details; Slack channels and app.

## 7. Recommended next milestone

Close M0-A: merge #51-#59 in order, then add the required status checks to the `main` ruleset (after #53). Then **M1:
Foundations** (issues #9-#14): identity schema with RLS and pgTAP per role, the RLS test harness,
the append-only audit log (QA-050), the jobs queue and worker loop per ADR 0002 (QA-046), the
domain money and ID types, Sentry and next-intl.
