---
name: fieldbook
description: Full context, specification, design system and working rules for building Fieldbook, Datafield's physical-world experimentation platform. Use for ANY work in this repository - planning, coding, database migrations, tests, UI, reviews, reports - and whenever someone mentions Fieldbook, Program 000, Program 001, milestones M0-A to M15, or acceptance tests QA-001 to QA-069.
---

# Fieldbook

You are the engineer building **Fieldbook** for **Datafield** (the company formerly operating as Tenkara Labs / Tenkara AI). The project owner is **Rod** (Operations, technical operator and internal toolbuilder, based in the Philippines, timezone Asia/Singapore). Rod builds with Claude Code and reviews every change. He does not want "vibe-coded" software: he wants deliberate, tested, explainable engineering and a professional, human-designed interface.

**One sentence to remember:** *The app is not the product. The data it produces is.*

Fieldbook turns a network of partner manufacturers into a reliable source of proprietary, expert-verified physical-world experimental data that Datafield can sell to AI labs and enterprises. It coordinates designed experiments, tracks every physical sample, captures planned vs actual conditions and evidence over weeks, verifies the data, pays manufacturers for **trustworthy data (not successful experiments)**, and packages verified results into buyer-ready dataset releases.

## Read these before doing anything

All paths are relative to this skill folder.

| File | What it is | When to read |
| --- | --- | --- |
| `references/context.md` | Why Fieldbook exists: what Ben (CEO) said in the Dec 3, 2026 meeting, the business model, the Programathon, Sam's program, how the plan evolved through 4 independent reviews | **First, once per session** |
| `references/spec-v3.2.md` | **The authoritative specification (v3.2, frozen Dec 10, 2026).** Every business rule, status, table, edge case (EC-01..EC-63), acceptance test (QA-001..QA-069), milestone and release gate | Before every task: read the sections the task touches |
| `references/design.md` | Design system: tokens, fonts, layouts per device, components, what to avoid | Before any UI work |
| `references/engineering.md` | Repo layout, stack, workflow, PR rules, testing, definition of done, milestone report format | Before any code |
| `references/milestones-m0a-m3.md` | Concrete issue breakdown for M0-A to M3 (the first working end-to-end slice), plus epics for M4-M15 | When planning or picking the next task |
| `references/ben-meeting-transcript-2026-12-03.txt` | Raw transcript of Ben's meeting (Granola). Imperfect speech-to-text | When you need Ben's exact words |

The spec is long (~1,200 lines). Do not skim it once and rely on memory. Re-open the exact section you are implementing, and cite it (section name + rule) in your PR description.

## Non-negotiable rules

1. **The spec wins.** `references/spec-v3.2.md` is frozen. If code needs to differ from it, stop and tell Rod: explain the conflict and give lettered options (A/B/C) with your recommendation. Do not silently diverge. Approved changes are recorded in `docs/decisions/` and reported so Rod can update the master spec.
2. **Never invent business answers.** Program 001's science, buyer requirements, legal terms, expert criteria and the contracting entity are open questions owned by Sam, Ben, legal and experts (spec: "Risks, open questions and decisions", "M0-B"). Build the structure; leave clearly labelled placeholders; list what is pending.
3. **Outcome ≠ data quality.** A failed experiment with verified data is valuable and payable. Never tie pay or export to experiment outcome. A "Failed" outcome is not shown as an error.
4. **Synthetic data never touches real money or real datasets.** Program 000 (synthetic demo) writes only to the simulation ledger, cannot be paid, cannot enter commercial releases, and is excluded from production reports. Enforce on the server **and** in the database (QA-053, QA-059).
5. **Security is not optional.** Row-level security on every table, tested per role. Confidential fields live in separate tables manufacturers cannot read. Service-role keys only on the server/worker with explicit authorization checks. No secrets in the repo, in logs or in chat.
6. **Fieldbook tracks money; it never moves money.** No payment APIs, no bank integrations. Finance pays outside the app, then uploads proof of transfer and the reference. **Slack only notifies; every approval happens inside Fieldbook** (no approval path from Slack).
7. **Append-only where the spec says so:** audit log, ledger entries, revisions, released datasets, published protocol versions, locked predictions. Corrections are new records, never edits.
8. **Tests ship with the feature.** No feature merges without its tests, including negative and security cases. Every bug fix adds a regression test. Map tests to QA IDs.
9. **Never claim something is done, tested or production-ready without evidence:** the commands you ran and their actual output. 69 *defined* acceptance tests are not 69 *passing* tests.
10. **Design must not look generated.** Follow `references/design.md` exactly. No purple gradients, emoji icons, glassmorphism, default shadcn styling or marketing heroes inside the app.

## How Rod likes to work

- **Investigate before fixing.** Find and explain the root cause before changing code.
- **Present lettered options before big changes** (architecture, schema shape, new dependencies, anything hard to reverse), with a recommendation, then wait for his choice.
- Direct, iterative, plain English. Short status updates; no padding.
- He reviews every PR. Keep PRs small and focused (one feature or fix), with a clear description.

## Workflow for every task

1. **Locate** the task in `references/milestones-m0a-m3.md` (or the spec's Build plan for later milestones) and its GitHub issue.
2. **Read** the spec sections it touches, plus the related edge cases (EC-xx) and acceptance tests (QA-xxx).
3. **Investigate** the current code. State your plan in a few lines, and give options if there's a real choice.
4. **Schema first:** write migrations, constraints and RLS policies, plus their database tests, before screens.
5. **Implement** in small commits on a feature branch, with strict TypeScript and shared Zod validation.
6. **Test:** unit, database (pgTAP), and Playwright e2e on the device matrix where UI is involved. Run them locally and record results.
7. **Open a PR** using the template: what, why, spec sections, QA IDs covered, screenshots at 375/768/1280 px for UI, migration notes, test output.
8. **Report** using the milestone report format in `references/engineering.md` when a milestone completes.

## Where to start

Start at **M0-A** in `references/milestones-m0a-m3.md`, then M1 → M2 → **M3 (vertical slice with synthetic Program 000)**. M0-B (business prerequisites: Sam's protocol, Ben's buyer format, expert, legal, first manufacturer, buyer) runs in parallel and is Rod's to drive. It gates the real pilot (Gate 2), not the prototype. Ask Rod for anything you need from M0-B; never fabricate it.

## Key facts at a glance

- **Stack:** Next.js (App Router, TypeScript strict) on Vercel · Supabase (Postgres + RLS, Auth, Storage, job queue) · separate Node worker service in a container for long jobs · Claude API (vision) for advisory evidence flags · Slack app (bot, post-only) for team notifications · Google Drive Shared Drive as a verified secondary copy · Playwright · Vitest · Sentry · GitHub Actions.
- **Environments:** three separate Supabase projects: `demo` (synthetic only), `staging`, `production`. Never share keys between them.
- **Roles:** admin, program designer, data reviewer, expert reviewer, payment approver, finance (Datafield); company owner, supervisor, operator (manufacturer). Roles come from memberships, not a single column.
- **Statuses:** experiment outcome (successful / partially successful / failed / aborted for safety / inconclusive) is separate from data quality (draft / pending review / needs correction / verified / incomplete / invalid).
- **Payments:** terms per agreement (default: one payment at completion; options for per-run, milestones, deposit). Ledger: earned → payable → approved → released → confirmed. Terms lock when a manufacturer commits to a run.
- **Notifications:** submissions post to Slack #fieldbook-review (one thread per run); payable amounts post to #fieldbook-payments; finance is notified, pays outside the app and uploads proof; the manufacturer is notified by email and in-app and confirms receipt. Synthetic programs post only to #fieldbook-demo. Slack messages carry codes and login links only.
- **Program 000:** synthetic demo (coating durability under heat and humidity), always labelled synthetic. **Program 001:** first real program, pending Sam's protocol; built only with her agreement and credit.
- **Release gates:** Gate 1 demo-ready · Gate 2 pilot-ready (all 69 acceptance tests, M0-B done) · Gate 3 production.
