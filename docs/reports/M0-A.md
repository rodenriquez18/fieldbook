# M0-A report: technical prerequisites

- **Date:** Dec 9, 2026
- **Status: not complete.** All eight issues are implemented and pass locally. Two of the four
  exit criteria need things only Rod can provide (a GitHub repository, hosted environments).
  Nothing is pushed yet: no repository was attached to the session.

## Exit criteria (spec: Build plan, M0-A)

| Criterion                      | Status               | Evidence                                                                                                                                 |
| ------------------------------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Hosts chosen                   | Done                 | ADR 0002 (jobs table), ADR 0003 (Railway, Singapore), docs/environments.md (Supabase Singapore, Vercel `fieldbook` and `fieldbook-demo`) |
| Environments created           | **Not done (Rod)**   | Supabase demo/staging refs, Vercel team and Railway project not yet provided                                                             |
| Program 000 defined            | Done, pending review | docs/program-000.md; demo choices and one open question listed below                                                                     |
| CI green on the empty skeleton | **Locally only**     | Every CI command passes locally (below); the workflow hasn't run on GitHub                                                               |

## 1. What was implemented

Eight stacked branches, one per M0-A issue, to be opened as PRs in this order (each targets the
previous one; merge in order):

| #   | Branch                   | Commit                                                                                           | Issue          |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------ | -------------- |
| 1   | `m0a/monorepo-bootstrap` | `chore: bootstrap pnpm monorepo`                                                                 | 1 Bootstrap    |
| 2   | `m0a/test-tooling`       | `test: add Vitest, Playwright device matrix, axe and local Supabase with pgTAP`                  | 2 Test tooling |
| 3   | `m0a/ci`                 | `ci: add GitHub Actions pipeline`                                                                | 3 CI           |
| 4   | `m0a/repo-governance`    | `chore: add PR and issue templates, CODEOWNERS and branch protection guide` (+ design checklist) | 4 Governance   |
| 5   | `m0a/environments`       | `docs: document environments and add .env.example`                                               | 5 Environments |
| 6   | `m0a/adrs`               | `docs: add ADRs 0001-0004`                                                                       | 6 ADRs         |
| 7   | `m0a/program-000`        | `docs: define synthetic Program 000`                                                             | 7 Program 000  |
| 8   | `m0a/test-matrix`        | `docs: add test matrix for QA-001..QA-069`                                                       | 8 Test matrix  |

## 2. Files and database migrations

- **No migrations** (the schema starts in M1).
- Workspace: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`, `.nvmrc`,
  `.editorconfig`, `.gitignore`, `.dockerignore`, `.prettierignore`, `tsconfig.json`,
  `eslint.config.mjs`, `prettier.config.mjs`, `vitest.config.ts`, `playwright.config.ts`,
  `README.md`, `CLAUDE.md` (Commands section filled in).
- `packages/config` (tsconfig, ESLint, Prettier), `packages/domain` (`APP_ENV` parsing, spec
  version), `apps/web` (Next.js placeholder page), `apps/worker` (entry point and Dockerfile).
- `supabase/config.jsonc` (sign-ups off, TOTP on), `supabase/tests/database/000-smoke.test.sql`.
- `e2e/smoke.spec.ts`, `e2e/support/a11y.ts`, `e2e/support/screenshots.ts`.
- `.github/workflows/ci.yml`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/*`,
  `.github/CODEOWNERS` (placeholder).
- `docs/spec/` (spec copy), `docs/branch-protection.md`, `docs/environments.md`,
  `.env.example`, `docs/decisions/0001`-`0004`, `docs/program-000.md`, `docs/test-matrix.md`.
- `scripts/check-spec-copy.mjs`, `scripts/generate-test-matrix.mjs`.

## 3. Acceptance tests executed

None: M0-A has no QA ids. All 69 are listed in docs/test-matrix.md as "not yet". The tests
below prove the tooling works, including that the guards can fail:

- pgTAP: pgTAP installed; **every public table has RLS**; **no public table readable by anon
  without a policy** (standing guards for every future migration). Proven to fail on a probe
  table without RLS, then pass once it was dropped.
- axe helper: proven to fail on a probe page (contrast, title, unlabelled input).
- gitleaks: proven to flag a fake Slack token.
- Test matrix check: proven to fail on a hand-edited scenario, and to keep Test file and Status
  on regeneration.

## 4. Actual test results (local, Dec 9, 2026)

Command: each CI step run separately, recording its own exit code.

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
### db exit=0            (supabase test db against the local stack)
  2 passed               (e2e: desktop-chromium, pixel-7)
### e2e exit=0
### OVERALL fail=0
gitleaks: 10 commits scanned, no leaks found
worker image: built; starts with APP_ENV=local; refuses without APP_ENV; runs as uid 1000 (node)
```

## 5. Known issues and limitations

1. **CI has never run on GitHub.** Every command in it was run locally. Not run locally:
   WebKit e2e (iPhone 14, iPad), because this sandbox has only Chromium; the workflow itself
   (no actionlint available). The first PR's CI run is the real proof.
2. **The worker image was built with a sandbox-only copy of the Dockerfile** that adds this
   sandbox's proxy certificate; the committed Dockerfile is otherwise identical. CI builds the
   committed file.
3. **ffmpeg is not in the worker image yet.** This sandbox's network blocks Debian's package
   mirrors, so it couldn't be tested here. It's added in M7 with the job that uses it.
4. **CODEOWNERS is a placeholder** until Rod's GitHub username is known.
5. **ESLint 9 and TypeScript 6** instead of the newest majors (ADR 0001: ecosystem support).
6. **ADR 0004 found contrast failures in design.md's tokens** (`--ink-faint` fails AA; input
   borders below 3:1; several operator pairs below AAA). Options are in the ADR.
7. The GitHub Project board can't be created from this session (GitHub's GraphQL API is blocked
   here). Milestones, labels and issues can be created through the REST API once the
   repository is attached.

## 6. Remaining dependencies

From Rod (technical):

- GitHub repository `owner/name`, attached to the session; Rod's GitHub username.
- Supabase demo and staging project refs (production later); Vercel team; Railway project.
- Branch protection enabled per docs/branch-protection.md once CI has run once.
- ADR 0004: option A, B or C for the token contrast corrections.
- Program 000: the control condition (options in docs/program-000.md) and the marked demo choices.

M0-B (Rod's track, unchanged): Sam's protocol, Ben's buyer format and contracting entity, expert
reviewer, legal reviewer, first manufacturer, prospective buyer, Shared Drive and service
account, finance details, Slack channels and app.

## 7. Recommended next milestone

Close M0-A first: push the branches as PRs, get CI green on GitHub (fixing anything WebKit or the
runner reveals), and create the hosted environments. Then **M1: Foundations**: identity schema with
RLS and pgTAP per role, the RLS test harness, the append-only audit log (QA-050), the jobs queue
and worker loop per ADR 0002 (QA-046), the domain money and ID types, Sentry and next-intl.
