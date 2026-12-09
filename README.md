# Fieldbook

Datafield's physical-world experimentation platform. _The app is not the product. The data it produces is._

The authoritative specification is [`docs/spec/spec-v3.2.md`](docs/spec/spec-v3.2.md) (v3.2, frozen).
Working rules for contributors (human and Claude Code) are in [`CLAUDE.md`](CLAUDE.md).

## Layout

| Path              | What                                                                        |
| ----------------- | --------------------------------------------------------------------------- |
| `apps/web`        | Next.js (App Router) web app, deployed on Vercel                            |
| `apps/worker`     | Long-running job worker (Docker, hosted on Railway)                         |
| `packages/domain` | Zod schemas, types and pure business rules shared by web, server and worker |
| `packages/config` | Shared TypeScript, ESLint and Prettier config                               |
| `supabase/`       | Migrations, pgTAP tests and the synthetic seed                              |
| `e2e/`            | Playwright specs, named by QA id                                            |
| `docs/`           | Spec copy, decisions (ADRs), environments, test matrix, milestone reports   |

## Requirements

- Node 22 (`.nvmrc`), pnpm 10 (`corepack enable`)
- Docker (for the local Supabase stack)

## Commands

```bash
pnpm install
pnpm dev            # web app on http://localhost:3000
pnpm typecheck
pnpm lint
pnpm build
```

Test commands are added by the test-tooling change; see `CLAUDE.md`.
