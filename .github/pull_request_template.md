<!-- Fieldbook PR template (engineering.md section 3). Keep PRs small: one feature or fix. -->

## What and why

Closes #

## Spec sections implemented

<!-- Section name + rule from docs/spec/spec-v3.2.md -->

## Acceptance tests covered (QA-xxx) and edge cases (EC-xx)

## Database changes (migrations, RLS, constraints)

<!-- "None" if none. Every new table: RLS enabled in the same migration, pgTAP tests per role. -->

## Screenshots (375 / 768 / 1280) - UI changes only

## Test results (paste actual command output summary)

```

```

## Risks / follow-ups

## Checklists

- [ ] Spec followed; any divergence approved and recorded in docs/decisions
- [ ] RLS tests for every new table, per role
- [ ] No secrets, keys or personal data in code, logs or fixtures
- [ ] Tests added for happy path AND negative/security cases
- [ ] Design checklist from design.md (UI only)
- [ ] docs/test-matrix.md updated for every QA id touched
