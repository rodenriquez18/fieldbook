Paste everything below the line into Claude Code as your first message, from inside the new (empty) repository after copying this package into it.

---

We're building **Fieldbook** for Datafield. Load the `fieldbook` skill and read, in this order:
1. `.claude/skills/fieldbook/references/context.md` (why we're building this; what Ben said)
2. `.claude/skills/fieldbook/references/spec-v3.2.md` (the frozen, authoritative spec; read all of it)
3. `.claude/skills/fieldbook/references/engineering.md`
4. `.claude/skills/fieldbook/references/design.md`
5. `.claude/skills/fieldbook/references/milestones-m0a-m3.md`

The spec is frozen at v3.2. Don't redesign it or expand the scope. Our goal is a working, reliable, well-tested application, starting with **M0-A** and moving toward the **M3 vertical slice** using synthetic **Program 000**. M0-B (Sam's protocol, buyer format, legal, expert, first manufacturer) is my track. Don't invent any of it; ask me.

Before writing application code:
1. Summarise back to me, in about 10 bullets, what Fieldbook is, why it exists, and the 5 rules you consider most critical. This is so I can confirm you understood.
2. List the GitHub milestones, labels, epics and the detailed M0-A issues you'll create (from `milestones-m0a-m3.md`), then create them in this repo and a GitHub Project board once I confirm.
3. Give me lettered options with a recommendation for: ADR 0002 (job queue: pgmq/Supabase Queues vs a `jobs` table) and ADR 0003 (where to host the worker container).
4. Tell me exactly which environment variables and settings you need from my Supabase (demo, staging, production) and Vercel projects. I'll set them myself; never ask me to paste secret keys into chat.

Then implement M0-A as small PRs: monorepo bootstrap, test tooling, CI, repo governance, environments doc, ADRs, the Program 000 doc and the test matrix. Every PR uses the template and includes actual test output.

When M0-A is done, send the milestone report (what was implemented, files and migrations, tests executed, actual results, known issues, remaining dependencies, recommended next milestone) and wait for my go-ahead before starting M1.

Working rules: investigate before fixing; lettered options before big changes; the spec wins; never claim anything is done or tested without evidence.
