# 0001: Stack and monorepo

- **Status:** Accepted
- **Date:** Dec 9, 2026
- **Spec:** "Architecture and background jobs"; engineering.md sections 1-2

## Context

The spec fixes the stack (Next.js on Vercel, Supabase, a separate Node worker, Zod, Vitest,
Playwright, GitHub Actions). This record pins the concrete versions and the few places where the
"current stable" version could not be used.

## Decision

One pnpm workspace: `apps/web`, `apps/worker`, `packages/domain`, `packages/config`, plus
`supabase/`, `e2e/` and `docs/`. Exact versions are pinned (`save-exact`), and the lockfile is
committed and installed with `--frozen-lockfile` in CI.

| Tool             | Version                                                | Note                                           |
| ---------------- | ------------------------------------------------------ | ---------------------------------------------- |
| Node.js          | 22 LTS (`.nvmrc`, `engines` >=22.12 <23)               | Same major in CI, Vercel, and the worker image |
| pnpm             | 10.28.0 (`packageManager`)                             | Via corepack                                   |
| Next.js / React  | 16.5.1 / 19.3.1                                        | App Router                                     |
| TypeScript       | 6.0.3                                                  | See deviation 1                                |
| Zod              | 4.6.7                                                  | `packages/domain` only                         |
| ESLint           | 9.39.5 + typescript-eslint 8.75.0 + Next plugin 16.5.1 | See deviation 2                                |
| Prettier         | 3.10.2                                                 |                                                |
| Vitest           | 5.1.2                                                  |                                                |
| Playwright / axe | 1.65.2 / @axe-core/playwright 4.14.1                   |                                                |
| Supabase CLI     | 3.5.0 (devDependency)                                  | Writes `supabase/config.jsonc`                 |
| gitleaks         | 8.30.1, Docker image pinned by digest                  | Run in CI without the licensed GitHub Action   |

**TypeScript settings:** `strict`, `noUncheckedIndexedAccess` (required by engineering.md), plus
`exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch` and
`verbatimModuleSyntax`. TypeScript 6 defaults `types` to none: `packages/domain` keeps it empty
(no Node APIs, so it is safe in the browser); the worker and web opt in to `node`.

**Domain package:** shared code is consumed from its build output (`dist/`). The root
`pnpm typecheck` builds it first; Vitest aliases it to `src/` so unit tests never need a build.

## Deviations from "current stable"

1. **TypeScript 6.0, not 7.0.** typescript-eslint 8.75 supports TypeScript `<6.1`, and Next's
   ESLint config depends on typescript-eslint. Revisit when typescript-eslint supports 7.
2. **ESLint 9, not 10.** `eslint-plugin-react` (pulled in by Next's lint rules) declares support
   up to ESLint 9. pnpm marks 9.39.5 as deprecated; it is still the newest version the Next
   ecosystem supports. Revisit with the same trigger.

Neither is a spec divergence: the spec names the tools, not the versions.

## Dependencies added beyond engineering.md's list

Only the parts the listed tools need: `@eslint/js`, `globals`, `typescript-eslint`,
`@next/eslint-plugin-next` (ESLint), `@types/*` (TypeScript), `supabase` (the CLI as a pinned
devDependency). Nothing that ships to users.

## Consequences

- Upgrades are deliberate PRs, with CI as the gate.
- The Supabase CLI version is the same for every developer and in CI.
