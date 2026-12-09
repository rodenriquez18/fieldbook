# How to use this package with Claude Code

1. Create your empty GitHub repository (e.g. `fieldbook`) and clone it locally.
2. Copy everything in this package into the repository root, keeping the folders:
   ```
   fieldbook/
   ├─ CLAUDE.md                      <- loaded automatically by Claude Code every session
   ├─ KICKOFF_PROMPT.md              <- paste into Claude Code as your first message
   └─ .claude/skills/fieldbook/
      ├─ SKILL.md                    <- the skill: rules, workflow, where to start
      └─ references/
         ├─ context.md               <- why: Ben's meeting, business model, Programathon, Sam, plan history
         ├─ spec-v3.2.md             <- the frozen authoritative spec (exported from the Claude Doc)
         ├─ engineering.md           <- stack, repo layout, workflow, testing, report format
         ├─ design.md                <- design system: tokens, fonts, layouts, components
         ├─ milestones-m0a-m3.md     <- issue breakdown M0-A to M3, epics M4-M15
         └─ ben-meeting-transcript-2026-12-03.txt  <- raw Granola transcript
   ```
   `.claude` starts with a dot, so it's hidden by default. Make sure it was copied (`ls -a`).
3. Commit the package as the first commit (`chore: add Claude Code project context`).
4. Open Claude Code in the repo and paste the contents of `KICKOFF_PROMPT.md`.
5. Connect Supabase (demo, staging, production projects) and Vercel yourself. Put keys only in Vercel and Supabase environment settings, never in the repo or chat.

**If the spec changes:** the master spec is the Claude Doc. Export it to markdown again and replace `references/spec-v3.2.md` (and update the version in its name and in SKILL.md).
