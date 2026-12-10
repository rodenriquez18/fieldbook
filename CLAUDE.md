# CLAUDE.md: Fieldbook

This repository is **Fieldbook**, Datafield's physical-world experimentation platform. *The app is not the product. The data it produces is.*

**Before any task, load the `fieldbook` skill** (`.claude/skills/fieldbook/SKILL.md`) and read the references it points to. The authoritative specification is `.claude/skills/fieldbook/references/spec-v3.2.md` (v3.2, frozen Dec 10, 2026).

## Always
- The spec wins. If code must differ from it, stop and give Rod lettered options with a recommendation.
- Investigate before fixing; explain the root cause first.
- Present lettered options before big or hard-to-reverse changes (schema shape, dependencies, architecture).
- Schema first: migrations plus RLS plus pgTAP tests before screens. RLS on every table.
- Tests ship with every feature (happy path plus negative/security), mapped to QA ids. Every bug fix gets a regression test.
- Small PRs on branches; never push to `main`. Fill in the PR template, including actual test output.
- Follow `references/design.md` for every UI change: tokens only, IBM Plex, screenshots at 375/768/1280 px.

## Never
- Never tie pay or export to experiment outcome. Failed but verified data is payable and exportable.
- Never let synthetic (Program 000) data touch the real ledger, payments, reports or commercial releases.
- Never move money. Fieldbook only records payments made outside the app (finance uploads proof of transfer).
- Never allow approvals from Slack. Slack only notifies, with codes and login links, never evidence or confidential data.
- Never put secrets, keys or real personal data in code, fixtures, logs or chat.
- Never invent M0-B business facts (Sam's protocol, buyer format, legal terms, expert criteria, contracting entity). Ask Rod.
- Never claim work is done, tested or production-ready without command output that proves it.

## Commands
- Install: `pnpm install` (Node 22, pnpm 10 via `corepack enable`)
- Dev: `pnpm dev` (web on http://localhost:3000)
- Unit tests: `pnpm test` (Vitest)
- DB tests: `pnpm db:start && pnpm db:test` (local Supabase in Docker, pgTAP)
- E2E: `pnpm --filter @fieldbook/web build && pnpm e2e` (Playwright, 4-device matrix; WebKit needs `pnpm exec playwright install webkit`)
- Typecheck/lint/format: `pnpm typecheck && pnpm lint && pnpm format:check`
- Build: `pnpm build`
