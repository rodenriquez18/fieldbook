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
- [ ] docs/test-matrix.md updated for every QA id touched

### Design checklist (UI changes only; design.md section 6)

- [ ] Uses only design tokens (no raw hex, no default shadcn styling)
- [ ] IBM Plex Sans / Mono only; tabular numbers on all figures; IDs in mono
- [ ] Screenshots attached at 375, 768 and 1280 px
- [ ] Phone uses record rows (no squeezed tables) and a sticky primary action
- [ ] Touch targets at least 44 px (48 px primary); inputs 16 px text
- [ ] Status shown with text, not colour alone; Failed outcome not styled as an error
- [ ] Empty, loading, error and offline states designed
- [ ] axe check passes; keyboard and focus verified
- [ ] SYNTHETIC marker visible on any Program 000 screen
- [ ] No gradients, glass effects, emoji or decorative shadows
