# Fieldbook design system

Fieldbook should look like a **precise working instrument made by people who understand factories and labs**: calm, exact and trustworthy. It must not look like a generated template. Operators use it on phones and tablets on factory floors, sometimes with gloves and in bright light. Datafield staff use it on desktops for dense review work.

The spec's "Interface design" section is the requirement. This file is the implementation guide. If they conflict, the spec wins.

---

## 1. Direction: "technical document"

Think of a well-made lab notebook, an engineering drawing or a printed test report: warm paper, black ink, thin ruled lines, precise numbers, and a single accent used for action. Confidence comes from **type, alignment and spacing**, not decoration.

### Never do this (the generated look)
- Purple, violet or blue gradients; gradient text; mesh or blob backgrounds
- Glassmorphism, frosted panels, glows, neon
- Emoji used as icons or status markers
- Big rounded cards (16 px+ radius) with heavy drop shadows everywhere; card walls as the default layout
- Marketing hero sections, oversized headlines or "Welcome back!" banners inside the app
- shadcn/ui or Tailwind defaults left as they are (default slate palette, default radius, default shadows)
- Inter, Geist or the system font as the whole identity
- Decorative icons with no label; an icon on every heading
- Too many colours; colour as the only carrier of meaning
- Spinners where a skeleton or a real empty state belongs
- Fake data that looks real (lorem dashboards, made-up charts) outside clearly labelled synthetic Program 000

---

## 2. Tokens

Define these as CSS variables (Tailwind theme) and **use only tokens**, never raw hex in components. Check every text/background pair with an automated contrast check (axe in Playwright). Adjust shades if any pair fails WCAG AA (AAA on operator screens).

### Colour

Values corrected for contrast on Dec 10, 2026 (ADR 0004, option A): every text pair meets AA, operator pairs meet AAA, input borders meet 3:1.

| Token | Value | Use |
| --- | --- | --- |
| `--paper` | `#F7F5F0` | App background (warm off-white) |
| `--surface` | `#FFFFFF` | Panels, tables, inputs |
| `--surface-sunken` | `#EFECE5` | Table header, read-only target values, code blocks |
| `--ink` | `#1B1C1E` | Primary text |
| `--ink-muted` | `#4C4E54` | Secondary text, labels, units |
| `--ink-faint` | `#696B71` | Placeholders and hints only (never essential text) |
| `--rule` | `#DAD5CB` | 1 px borders and dividers |
| `--rule-strong` | `#968D7C` | Input borders, table header bottom rule |
| `--accent` | `#0F5D5A` | Primary actions, links, focus ring, selected state (deep teal) |
| `--accent-hover` | `#0B4A48` | Hover/pressed |
| `--accent-tint` | `#E2EEED` | Selected rows, active nav background |
| `--ok` / `--ok-tint` | `#265830` / `#E5EFE4` | Data quality **Verified**, sync OK |
| `--warn` / `--warn-tint` | `#6E4800` / `#FAEFD7` | Needs correction, overdue, flags |
| `--bad` / `--bad-tint` | `#8D261E` / `#F7E3E0` | **Invalid** data, safety incidents, destructive actions |
| `--info` / `--info-tint` | `#34506B` / `#E6ECF2` | Experiment outcomes, unscheduled, informational |
| `--synthetic` / `--synthetic-tint` | `#644915` / `#F3EAD6` | The "SYNTHETIC" marker on Program 000 everywhere |

**Meaning rules:**
- Red (`--bad`) is only for data-quality problems, safety and destructive actions.
- **Experiment outcomes (Successful, Failed, Aborted, Inconclusive) always use the neutral `--info` style.** A failed experiment is valid data, not an error.
- Status is never shown by colour alone. Always pair it with a text label (and an icon or shape where helpful).
- Every synthetic record and screen shows a persistent `SYNTHETIC` badge or ribbon in `--synthetic`.

### Typography

- **IBM Plex Sans** (400, 500, 600) for the interface. **IBM Plex Mono** (400, 500) for sample IDs (`FB-001-R003-S01`), codes, measurements, checksums, timestamps and versions.
- Load with `next/font/google` (self-hosted at build), `display: swap`. No other font families.
- `font-variant-numeric: tabular-nums` on every number, table cell, metric and amount.
- Scale (px / line-height): **12/16** captions and meta · **14/20** dense table text (desktop) · **16/24** body and **all form inputs** (prevents iOS zoom) · **20/28** section titles · **24/32** page titles · **30/36** rare, for the operator "Today's work" count only. No other sizes.
- Weights: 400 body, 500 labels and table headers, 600 titles. Never 700+, never italics for emphasis in UI.
- Units sit beside values in `--ink-muted` at the same size: `2,450 cP`, `60 °C`, `800 RPM`.
- Sentence case everywhere ("Log production run", not "Log Production Run"). Use uppercase only for tiny labels like `SYNTHETIC`, with letter-spacing 0.04em.

### Space, shape, depth

- 4 px grid: spacing tokens 4, 8, 12, 16, 24, 32, 48.
- Radius: **4 px** inputs, buttons and badges · **6 px** panels and dialogs · nothing rounder (no pills except tiny count badges).
- Borders, not shadows: 1 px `--rule`. Shadows only on floating layers (menus, popovers, dialogs, toasts): `0 1px 2px rgb(0 0 0 / .06), 0 4px 12px rgb(0 0 0 / .08)`.
- Content max width on desktop is 1280 px; forms max 720 px.

### Icons and motion

- **Lucide** only, 1.5 stroke, 16 px (dense) / 20 px (default) / 24 px (operator primary actions). Operator screens always pair an icon with a text label.
- Motion is functional only: 120-150 ms ease-out for state changes. No bouncing, parallax or decorative animation. Honour `prefers-reduced-motion`.

---

## 3. Layout by device

| | Phone (360-430 px) | Tablet (768-1024 px) | Desktop (1280 px +) |
| --- | --- | --- | --- |
| Navigation | Bottom tab bar: **Home · Tasks · Samples · Account** (operators); 56 px plus safe-area inset | Collapsible left rail (icons + labels) | Fixed left sidebar, 240 px |
| Page header | Title plus one primary action; back arrow | Title, breadcrumbs, actions | Title, breadcrumbs, filters, actions |
| Primary action | **Sticky bottom action bar**, full width, 48 px | Inline at the form end plus a sticky bar on long forms | Inline, right-aligned |
| Tables | **Record rows** (see below), never a horizontal-scroll table | Priority columns, sticky first column, horizontal scroll for the rest | Full table |
| Forms | One column | Two columns where fields pair naturally (target / actual) | Two or three columns, inline validation |

Test every screen at **375, 768 and 1280 px** (Playwright screenshots in every UI PR), plus 360 px and landscape tablet for operator flows.

---

## 4. Components

Build on **shadcn/ui + Radix** for accessibility, but restyle everything through the tokens above. Nothing ships with default shadcn styling.

### Tables (desktop and tablet)
- Header row on `--surface-sunken`, 500 weight, 12-14 px, a bottom rule in `--rule-strong`, sticky.
- Rows 40 px (dense) / 48 px (comfortable), separated by a 1 px `--rule`. No zebra stripes, no row shadows.
- Numbers right-aligned with tabular figures. IDs and codes in Plex Mono. Text left-aligned.
- Status column uses badges (below). Row hover is `--accent-tint` at low opacity, and the whole row is clickable with a visible focus ring.
- Sorting and filtering are shown in the header, with pagination or virtualised scrolling for long lists, never infinite blank loading.

### Record rows (phone replacement for tables)
A compact stacked row, separated by rules rather than floating cards:
```
FB-001-R003-S01                     [Needs correction]
Day 14 observation · due today
Viscosity 2,450 cP · 2 photos
```
- Line 1: the ID in mono, with the status badge right-aligned. Line 2: what or when. Line 3: key values.
- The whole row is one tap target (at least 64 px tall). Swipe actions are not used.

### Badges
- 4 px radius, 12 px text, 500 weight, a tint background with a coloured text and border.
- Data quality: Draft (neutral) · Pending review (info) · Needs correction (warn) · Verified (ok) · Incomplete (warn) · Invalid (bad).
- Outcome (always info style): Successful · Partially successful · Failed · Aborted for safety · Inconclusive.
- Submission state: Draft · Saved on this device · Sending 42% · Received 14:32 · Needs correction.

### Forms (operator-critical)
- Label above the field (14 px, 500), help text below (12-14 px, muted), error below in `--bad` with an icon and plain words.
- Inputs 48 px tall on phone and tablet (44 px minimum on desktop), 16 px text, 4 px radius, 1 px `--rule-strong` border, and a 2 px `--accent` focus ring with offset.
- Numbers use `inputmode="decimal"`, with the unit shown as a fixed suffix inside the field.
- **Target vs actual:** the target is shown read-only on `--surface-sunken` directly beside or above the actual input; a deviation outside tolerance shows an inline note field.
- Out-of-range values are **accepted with a note**, never blocked. Only impossible or malformed values are blocked.
- Autosave indicator in the header: "Saved on this device · 14:31". It never says "Saved" when it means locally.
- Destructive or irreversible actions need a confirm dialog that names the object.

### Buttons
- Primary: `--accent` fill, white text, 500 weight. Secondary: `--surface` with a `--rule-strong` border. Tertiary: text with an underline on hover.
- Heights 48 px (operator) / 40 px (desktop dense). Only one primary button per view.

### Camera screen
- Full-bleed preview, with the photo instruction and example thumbnail at the top. A live quality indicator (exposure, sharpness, label detected) as text plus colour: "Too dark: move closer to light".
- Shutter at least 72 px, bottom centre, thumb-reachable, and works with gloves.

### Empty, loading, error, offline
- Empty: one sentence on what goes here and the action that fills it. No illustrations or emoji.
- Loading: skeletons that match the final layout.
- Error: what happened, what was kept, and what to do next.
- Offline: a persistent top banner, "Offline: your work is saved on this device and will send when you're back online."

---

## 5. Accessibility and factory conditions

- WCAG 2.2 AA everywhere; **AAA contrast on operator screens** (bright light, glare).
- Touch targets at least 44 × 44 px, and 48 px for primary operator actions. At least 8 px between adjacent targets.
- No hover-only interactions. Everything is reachable by keyboard, with a visible focus.
- Text resizes to 200% without loss of function.
- Screen-reader labels on all controls and icons; status changes announced via live regions.
- Interface strings are externalised from day one (next-intl), with no hard-coded copy in components.

---

## 6. Design checklist (copy into the PR template)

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
