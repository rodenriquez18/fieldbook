# Decision records

One file per non-obvious decision (spec: Build plan > engineering practices).
Format: context, options, decision, consequences. Numbered, never renumbered.

A decision that makes the code differ from the spec is recorded here **and** reported in the
milestone report, so Rod can update the master spec.

| ADR                                     | Title                                                 | Status                                       |
| --------------------------------------- | ----------------------------------------------------- | -------------------------------------------- |
| [0001](0001-stack-and-monorepo.md)      | Stack and monorepo                                    | Accepted                                     |
| [0002](0002-job-queue.md)               | Job queue: `jobs` table with `FOR UPDATE SKIP LOCKED` | Accepted (Rod, Dec 9, 2026)                  |
| [0003](0003-worker-hosting.md)          | Worker hosting: Railway, same region as Supabase      | Accepted (Rod, Dec 9, 2026)                  |
| [0004](0004-fonts-and-design-tokens.md) | Fonts and design tokens                               | Accepted (Rod, Dec 10, 2026: option A)       |
| [0005](0005-loading-states.md)          | Loading states without streaming                      | Proposed (option A in place; Rod to confirm) |
| [0006](0006-manufacturer-portal.md)     | Manufacturer portal (Ben's list)                      | Accepted (Rod, Dec 15, 2026)                 |
| [0007](0007-video-processing.md)        | Video evidence processed by the background worker     | Accepted (Rod, Dec 16, 2026: worker)         |
| [0008](0008-supervisor-step.md)         | Supervisor step: hold, check, release                 | Accepted (Rod, Dec 16, 2026: option A)       |
