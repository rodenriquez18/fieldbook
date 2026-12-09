# Branch protection for `main`

`main` is protected: no direct pushes, every change through a pull request with green checks
(spec: "Testing and QA" > pull-request workflow; engineering.md section 3).

Rod enables this in GitHub: **Settings → Rules → Rulesets → New branch ruleset** (or
Settings → Branches → Add rule), target `main`.

## Settings

| Setting                                          | Value                                                                                                                                                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Restrict deletions                               | On                                                                                                                                                         |
| Block force pushes                               | On                                                                                                                                                         |
| Require a pull request before merging            | On                                                                                                                                                         |
| Required approvals                               | 0 while Rod is the only reviewer; 1 once a second person is available (spec: "merging needs green checks plus a review when a second person is available") |
| Require review from Code Owners                  | On, once CODEOWNERS names Rod                                                                                                                              |
| Dismiss stale approvals on new commits           | On                                                                                                                                                         |
| Require conversation resolution                  | On                                                                                                                                                         |
| Require status checks to pass                    | On                                                                                                                                                         |
| Require branches to be up to date before merging | On                                                                                                                                                         |
| Require linear history                           | On (squash merges)                                                                                                                                         |
| Allowed merge methods                            | Squash only                                                                                                                                                |
| Bypass list                                      | Empty (admins included)                                                                                                                                    |

## Required status checks

These are the job names in `.github/workflows/ci.yml`. They appear in the picker only after the
workflow has run once on a pull request.

| Check                                   | What it proves                                                      |
| --------------------------------------- | ------------------------------------------------------------------- |
| `checks (typecheck, lint, unit, build)` | Types, lint, formatting, spec copy, Vitest, production build        |
| `db (pgTAP)`                            | Migrations apply to a fresh database; RLS and constraint tests pass |
| `e2e (chromium)`                        | Playwright on Desktop Chromium and Pixel 7, with axe                |
| `e2e (webkit)`                          | Playwright on iPhone 14 and iPad, with axe                          |
| `secrets (gitleaks)`                    | No secrets anywhere in git history                                  |
| `worker image (docker build)`           | Worker container builds and starts                                  |

If a job is renamed, update this list and the ruleset in the same PR.

## Repository settings

- **Code security → Secret scanning and push protection:** on.
- **Actions → General → Workflow permissions:** read repository contents only.
- **Pull requests:** allow squash merging only; automatically delete head branches.
