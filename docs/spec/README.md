# Specification

`spec-v3.2.md` is a read-only copy of the frozen Fieldbook specification (v3.2).

- The **master** spec is Rod's Claude Doc. The copy Claude Code reads is
  `.claude/skills/fieldbook/references/spec-v3.2.md`.
- This file must stay byte-identical to the skill copy; CI runs
  `pnpm check:spec-copy` to enforce it.
- To update: export the Claude Doc to markdown, replace the skill copy, then copy it here.
