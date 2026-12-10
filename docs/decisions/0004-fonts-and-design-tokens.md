# 0004: Fonts and design tokens

- **Status:** Accepted (Rod, Dec 10, 2026: option A, corrected values everywhere)
- **Spec:** "Interface design"; design.md sections 2 and 5

## Fonts (decided by design.md)

IBM Plex Sans (400, 500, 600) and IBM Plex Mono (400, 500), loaded with `next/font/google`.
Next downloads the files at build time and serves them from Fieldbook's own domain, so browsers
never contact Google (the spec's "self-hosted"). `display: swap`, Latin subset; no other
families. Tabular figures on every number.

## Tokens (decided by design.md)

The colour, type, spacing, radius and shadow tokens in design.md section 2 become CSS variables
in one stylesheet, exposed to Tailwind through its theme, and shadcn/ui components are restyled
only through them. Components never use raw hex. A unit test in M2 recomputes the contrast of
every text/background pair below, so a future token edit can't silently break it.

## Contrast check of design.md's tokens (computed Dec 9, 2026, WCAG 2.x formula)

| Pair                                                               | Ratio                 | AA text (4.5) | AAA text (7)  |
| ------------------------------------------------------------------ | --------------------- | ------------- | ------------- |
| `--ink` on `--paper` / `--surface` / `--surface-sunken`            | 15.65 / 17.05 / 14.45 | pass          | pass          |
| `--ink-muted` on `--paper`                                         | 6.55                  | pass          | **fail**      |
| `--ink-muted` on `--surface`                                       | 7.13                  | pass          | pass          |
| `--ink-muted` on `--surface-sunken`                                | 6.05                  | pass          | **fail**      |
| `--ink-faint` on `--surface`                                       | 4.13                  | **fail**      | fail          |
| `--ink-faint` on `--paper`                                         | 3.79                  | **fail**      | fail          |
| `--accent` on `--paper`                                            | 6.85                  | pass          | **fail**      |
| white on `--accent` (primary button)                               | 7.47                  | pass          | pass          |
| `--ok` on `--ok-tint` (Verified badge)                             | 5.43                  | pass          | **fail**      |
| `--warn` on `--warn-tint`                                          | 5.19                  | pass          | **fail**      |
| `--bad` on `--bad-tint`                                            | 5.90                  | pass          | **fail**      |
| `--info` on `--info-tint` (outcome badges)                         | 7.04                  | pass          | pass          |
| `--synthetic` on `--synthetic-tint`                                | 6.44                  | pass          | **fail**      |
| `--rule-strong` on `--surface` (input border; WCAG 1.4.11 needs 3) | 2.18                  | —             | **fails 3:1** |

Three problems:

1. `--ink-faint` fails AA. design.md limits it to placeholders and hints, but hints are text and
   WCAG applies to them.
2. `--rule-strong` input borders are below the 3:1 that WCAG 1.4.11 asks for the boundary that
   identifies an input.
3. design.md and the spec require **AAA on operator screens**. Muted text on paper, the accent on
   paper, and the ok, warn, bad and synthetic badges don't reach 7:1.

design.md says: "Adjust shades if any pair fails WCAG AA (AAA on operator screens)."

### Minimal corrections (same hue, darkened until they pass)

| Token           | design.md | Corrected | Result                            |
| --------------- | --------- | --------- | --------------------------------- |
| `--ink-faint`   | `#7A7D83` | `#696B71` | 4.52-5.33 on all backgrounds (AA) |
| `--rule-strong` | `#B5AFA3` | `#968D7C` | 3.01 on paper, 3.28 on surface    |
| `--ink-muted`   | `#55585E` | `#4C4E54` | 7.05-8.32 (AAA)                   |
| `--accent`      | `#0F5F5C` | `#0F5D5A` | 7.05 on paper (AAA)               |
| `--ok`          | `#2E6B3A` | `#265830` | 7.06 on its tint                  |
| `--warn`        | `#8A5A00` | `#6E4800` | 7.10 on its tint                  |
| `--bad`         | `#A12B22` | `#8D261E` | 7.01 on its tint                  |
| `--synthetic`   | `#6B4E16` | `#644915` | 7.00 on its tint                  |

### Options for Rod

- **A. Adopt the corrected values everywhere (recommended; chosen).** One palette, every screen meets the
  stricter operator target, and the visual change is slight (each colour is a little darker).
- B. Keep design.md's values on staff screens and use the corrected values only on operator
  screens. Meets the rule, but two palettes to maintain and test.
- C. Fix only the AA failures (`--ink-faint`, `--rule-strong`) and accept AA on operator screens.
  This contradicts the spec's AAA requirement, so it would be a recorded divergence.

**Decision:** option A. design.md's token table in this repository was updated on Dec 10, 2026. If Rod keeps a separate master copy of design.md, it needs the same values.
