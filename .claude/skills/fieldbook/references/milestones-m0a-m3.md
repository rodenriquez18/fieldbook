# Milestones: issue breakdown

How to turn the spec's Build plan into GitHub Issues and a GitHub Project, with the first milestones (M0-A to M3) broken into concrete issues. M3 is the **vertical slice**: the whole journey working end to end with synthetic Program 000. Every later milestone extends that working slice.

---

## GitHub setup (first task in M0-A)

- **Project board** "Fieldbook" with columns: Backlog · Ready · In progress · In review · Done.
- **Milestones** in GitHub: `M0-A`, `M1` … `M15` (and `M0-B` for Rod's business track).
- **Labels:** `area:db`, `area:auth`, `area:ui`, `area:operator`, `area:review`, `area:money`, `area:dataset`, `area:worker`, `area:infra`, `type:feature`, `type:test`, `type:bug`, `type:chore`, `security`, `synthetic`, `blocked:m0-b`.
- **Issue template:** Summary · Spec sections · Acceptance tests (QA ids) and edge cases (EC ids) · Definition of done · Dependencies.
- One **epic issue per milestone** (M4-M15 below), plus detailed issues for M0-A to M3. Break later epics into detailed issues only when their milestone starts.

---

## M0-A: Technical prerequisites

*Exit: hosts chosen, environments created, Program 000 defined, CI green on the empty skeleton.*

1. **Bootstrap the monorepo:** pnpm workspace (`apps/web`, `apps/worker`, `packages/domain`, `packages/config`), TypeScript strict, ESLint, Prettier, `.editorconfig`, README, and the skill copied into `docs/spec/`.
2. **Test tooling:** Vitest configured for the workspace; Playwright with the 4 device projects and axe; the Supabase CLI local stack; a pgTAP smoke test.
3. **CI** (`.github/workflows/ci.yml`): install → typecheck → lint → unit → `supabase start` + `supabase test db` → build → Playwright (Chromium and WebKit) → secret scanning (gitleaks). Cache pnpm. Upload Playwright reports and screenshots as artifacts.
4. **Repo governance:** PR template (from `engineering.md`), issue templates, `CODEOWNERS` (Rod), and `docs/branch-protection.md` listing the exact required checks for Rod to enable.
5. **Environments:** `docs/environments.md` documenting the 3 Supabase projects (demo / staging / production) and the Vercel environments. `.env.example` lists variable names only. Linking a Vercel preview to staging and the demo deployment to the demo project.
6. **ADRs:** 0001 stack and monorepo, 0002 job queue (pgmq vs `jobs` table: present options to Rod), 0003 worker hosting (options to Rod), 0004 fonts and design tokens.
7. **Program 000 definition** (`docs/program-000.md`, below), as the seed source for M3.
8. **Test matrix:** `docs/test-matrix.md` listing QA-001..QA-069, each "not yet".

### Program 000: synthetic demo program (illustrative, not a validated protocol)

- **Type:** synthetic demo. Always shown with a `SYNTHETIC` marker; writes only to the simulation ledger; can never enter a commercial release.
- **Research objective:** how cure temperature and humidity exposure affect the durability of a protective coating over 30 days.
- **Model prediction (locked before runs):** a recorded synthetic prediction, e.g. "No blistering at day 30 under all conditions."
- **Variables:**
  - Independent: cure temperature (25 °C, 60 °C); humidity exposure (50% RH, 90% RH)
  - Controlled: coating thickness (target 100 µm ± 10); substrate (steel panel, 100 × 150 mm)
  - Dependent: blistering (yes/no plus a density rating 0-5); adhesion rating (0-5); gloss change (%); photo against the reference card
- **Design:** 2 × 2 = 4 conditions × 2 replicates = 8 runs, plus a control. In M3, use **1 condition, 1 run, 1 sample** only.
- **Samples:** 1 panel per run, stored at the assigned humidity condition.
- **Observations:** day 0, 7, 14, 30 (window ± 1 day, late limit 2 days).
- **Acceptance:** no blistering and adhesion ≥ 4 at day 30. **Safety stop:** solvent odour or fumes beyond normal, which means stop and report.
- **Demo story:** the 90% RH condition shows blistering at day 7, so the outcome is **Failed**. The data is complete and verified, so the run still earns (simulation ledger) and appears in the release. The locked prediction ("no blistering") is contradicted, which feeds the evaluation file.

---

## M1: Foundations

*Exit: CI green including RLS baseline tests, QA-046 and QA-050.*

1. **Identity schema:** `organizations`, `profiles`, `memberships`, `membership_roles`, `invites` (token stored as a hash), with RLS and pgTAP tests per role. Role enums match the spec.
2. **RLS test harness:** pgTAP helpers to act as any role or organisation; a baseline cross-tenant denial test.
3. **Audit log:** append-only `audit_log` with a trigger refusing UPDATE/DELETE for all roles (QA-050), and a helper to write audit events from server actions.
4. **Job queue plus worker skeleton:** queue per ADR 0002; worker loop with idempotency keys, retries with backoff, timeout, max attempts, dead-letter, and a manual retry function (QA-046 test: a crash after side effects doesn't repeat them).
5. **Domain package:** money type (integer minor units plus currency), half-even rounding, ID formats, status enums with unit tests.
6. **Sentry** for web and worker (no personal data), and **next-intl** scaffolding.

## M2: Access and app shell

*Exit: QA-001, QA-003 pass; the shell is responsive at 375/768/1280 px.*

1. **Invites:** server-only creation; single-use, email-bound, 7-day expiry; accept flow; resend and cancel; EC-29 and EC-30 handled.
2. **Login:** magic link; MFA (TOTP) required for admin and payment-approver roles.
3. **Active-session enforcement:** every request checks the membership is active; disabling revokes sessions (QA-003).
4. **Design foundation:** tokens, Plex fonts and base components restyled per `design.md`; Storybook optional (ask Rod).
5. **App shell:** operator bottom tabs, tablet rail, desktop sidebar; installable PWA manifest; offline banner component; SYNTHETIC ribbon component.
6. **Cross-tenant tests:** QA-001 (direct URL and API), plus QA-044 groundwork (storage path denial).

## M3: Vertical slice with synthetic Program 000

*Exit: the full slice passes end to end in CI (Desktop plus Pixel 7) and by hand on a real phone. It becomes the demo and the backbone that M4-M15 extend.*

Build each module in its **simplest correct form on the real schema**. No throwaway tables.

1. **Program and protocol (minimal):** `programs` (with `program_type = synthetic`), `program_confidential`, `protocol_versions` (locked on publish), `variables` (with roles), `design_conditions`, `observation_templates`; a locked `model_predictions` record. Seed Program 000 from `docs/program-000.md`.
2. **Manufacturer and assignment (minimal):** one demo manufacturer with a passed qualification record (hard blockers satisfied), an assignment, and a synthetic agreement accepted. The run commits with locked terms (`committed_at`, `terms_version`).
3. **Run and sample:** the operator logs production with **target vs actual** and a deviation note; the server generates the sample code `FB-000-R001-S01`; QR label PDF; scan-to-open (camera, typed fallback flagged).
4. **Observations:** schedule generation (day 0/7/14/30), two submitted observations (day 0 normal, day 7 blistering), with saved-on-device vs received states.
5. **Evidence:** in-app photo capture, exposure and sharpness check, direct signed upload, original kept, thumbnail derivative via the worker; checksum stored.
6. **Review:** data review (Verified), expert verification with one graded annotation ("Observed fact: blistering at day 7"; "Hypothesis: moisture ingress at 90% RH"); outcome confirmed **Failed**.
7. **Money (simulation only):** the verified run writes a **simulation ledger** entry; there's no real ledger row, and the payment API refuses synthetic programs (QA-053).
8. **Dataset release (minimal):** Dataset Studio builds a synthetic-labelled release (README, protocol.json, experiments.csv, samples.csv, observations.csv, evidence/, model_predictions.json, data_dictionary.md, quality_report.md, manifest.json with SHA-256). The build is deterministic: rebuilding gives identical checksums (QA-056 baseline).
9. **Slice e2e test:** `e2e/m3-vertical-slice.spec.ts` covering the full story, plus QA-005 (failed outcome verified, eligible and exported), with screenshots at 3 widths.

---

## M4-M15: epics (break down when each starts)

| Milestone | Scope (see the spec's Build plan) | Exit tests |
| --- | --- | --- |
| M4 Experiment designer | Program types, confidential data, locked predictions, variables, design matrix and warnings, sampling plan, schedules, all field types, units and conversion, guidelines, templates, preview, expert approval and re-approval, versioning | QA-002, QA-004, QA-031, QA-033, QA-038 |
| M5 Manufacturers and agreements | Capability profiles, qualification (hard blockers vs conditional), device checks, agreements with permitted uses, payment terms, clickwrap, amendments | QA-025, QA-032, QA-051, QA-052, QA-061 |
| M6 Runs, samples, operator forms | Today's work, targets/actuals, deviations, formulation tables, labels, custody, saved vs received, shared devices, incidents, supervisor tools | QA-006-009, QA-042, QA-043, QA-048 |
| M7 Evidence capture | Camera, quality checks, upload queue, originals and derivatives, hashes, capture sessions, Claude review job, video frames | QA-010-012, QA-023, QA-044 |
| M8 Observations and scheduling | Schedules, windows, late limits, missed and unscheduled, reminders, checklists | QA-013, QA-014, QA-034 |
| M9 Measurements and instruments | Equipment and calibration, file upload, column mapping, parsing, excursions | QA-028, QA-047 |
| M10 Review and verification | Risk-sorted queue, data review, expert verification, graded annotations, revisions, disputes, evidence requests, audits, Slack #fieldbook-review notifications | QA-005, QA-015, QA-024, QA-029, QA-063-065, QA-068 |
| M11 Payments | Ledger, terms, separation of duties, idempotency, reconciliation, early close, deposits, financial edge cases, simulation ledger isolation, Slack #fieldbook-payments, finance role, invoice and proof-of-transfer uploads, manufacturer notices | QA-016, QA-017, QA-026, QA-027, QA-030, QA-040, QA-041, QA-045, QA-053, QA-054, QA-059, QA-066, QA-067, QA-069 |
| M12 Dataset Studio | Inclusion policies, anonymisation, scientific sign-off, data rights review, grouped splits, lifecycle, correction and recall, deterministic and runnable generators | QA-018-020, QA-035-037, QA-039, QA-049, QA-055-058, QA-060, QA-062 |
| M13 Storage and retention | Drive copy and verification, restore tests, archive policy | QA-021, QA-022 |
| M14 Hardening and demo | Full device matrix, real devices, performance, accessibility, security review, demo seed, synthetic example release | Gate 1 |
| M15 Pilot readiness | Calibration, lawyer-reviewed terms, audit procedure, onboarding guide, first manufacturer qualified | Gate 2 |

## M0-B: Business prerequisites (Rod's track, in parallel)

These are tracked as issues labelled `blocked:m0-b` and assigned to Rod. Claude Code never fills them in.

- Sam: Program 001 protocol and confirmed collaboration
- Ben: buyer deliverable format, positioning, contracting entity
- A qualified expert reviewer, qualification criteria and grouping rules for held-out splits
- A legal reviewer: agreements, permitted uses, data rights
- A first manufacturer willing to be qualified
- A prospective buyer to validate the dataset format
- Shared Drive plus a Google service account
- Finance: invoice requirement, payment methods, who holds the finance role
- Slack: channel names (#fieldbook-review, #fieldbook-payments, #fieldbook-demo) and installing the Fieldbook Slack app
