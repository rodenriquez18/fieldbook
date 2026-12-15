# Test matrix

Every acceptance test in the spec (QA-001..QA-069), the milestone whose exit it gates, the test
file that implements it, and its **last actual result**. A test that isn't written is "not yet",
never "passing" (engineering.md section 4). Rows are generated from `docs/spec/spec-v3.2.md` by
`node scripts/generate-test-matrix.mjs`; only the Test file and Status columns are edited by hand.

Status values: `not yet` · `failing` · `passing (<date>, <CI run or command>)`.

Gates: **Gate 1** needs QA-001..QA-005 passing on all four devices plus a real phone; **Gate 2**
needs every row passing.

## Summary

- Defined: 69
- Passing: 69
- Not yet: 0

## Acceptance tests

| QA id | Scenario | Expected | Exit milestone | Test file | Status |
| --- | --- | --- | --- | --- | --- |
| QA-001 | Manufacturer A opens Manufacturer B's run by URL | Access denied | M2 | e2e/qa-001-cross-tenant.spec.ts; supabase/tests/database/010-identity.test.sql | passing on all four devices (CI, Dec 15, 2026: desktop-chromium, pixel-7, iphone-14, ipad); real phone pending (Rod) |
| QA-002 | Operator requests confidential program fields via the API | Not returned | M4 | e2e/m4-designer.spec.ts; supabase/tests/database/050-programs-contracts.test.sql; supabase/tests/database/090-designer.test.sql | passing on all four devices (CI, Dec 15, 2026: desktop-chromium, pixel-7, iphone-14, ipad); real phone pending (Rod) |
| QA-003 | Disabled operator submits with an open session | Denied | M2 | e2e/auth.spec.ts; supabase/tests/database/010-identity.test.sql | passing on all four devices (CI, Dec 15, 2026: desktop-chromium, pixel-7, iphone-14, ipad); real phone pending (Rod) |
| QA-004 | Designer edits a published protocol | New version; existing runs keep theirs | M4 | e2e/m4-designer.spec.ts; supabase/tests/database/050-programs-contracts.test.sql; supabase/tests/database/090-designer.test.sql | passing on all four devices (CI, Dec 15, 2026: desktop-chromium, pixel-7, iphone-14, ipad); real phone pending (Rod) |
| QA-005 | Failed experiment with complete evidence | Verifiable, payable, exportable | M10 | e2e/m3-vertical-slice.spec.ts; supabase/tests/database/070-review-money-releases.test.sql | passing on all four devices (CI, Dec 15, 2026: desktop-chromium, pixel-7, iphone-14, ipad); real phone pending (Rod) |
| QA-006 | Actual condition differs from target | Actual kept; deviation flagged | M6 | supabase/tests/database/060-work.test.sql | passing at database level (CI, Dec 11, 2026) |
| QA-007 | Out-of-range observation | Preserved with note and review | M6 | supabase/tests/database/060-work.test.sql | passing at database level (CI, Dec 11, 2026) |
| QA-008 | Operator scans another run's sample | Mismatch caught before submission | M6 | e2e/m6-operator.spec.ts; supabase/tests/database/110-runs-operator.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-009 | One batch split into several samples | Each keeps its own history | M6 | e2e/m6-operator.spec.ts; supabase/tests/database/110-runs-operator.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-010 | Same photo on two runs | Duplicate flagged | M7 | e2e/m7-evidence.spec.ts; supabase/tests/database/120-evidence-capture.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-011 | Connection drops during upload | Upload recovers; nothing lost | M7 | e2e/m7-evidence.spec.ts | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-012 | AI provider down | Evidence kept; human review works | M7 | e2e/m7-evidence.spec.ts; supabase/tests/database/120-evidence-capture.test.sql; apps/worker/src/jobs/ai-review.test.ts | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-013 | Observation window crosses DST or time zone | Correct window | M8 | supabase/tests/database/130-schedule.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-014 | One observation missed | Recorded as missed; later ones valid | M8 | e2e/m8-schedule.spec.ts; supabase/tests/database/130-schedule.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-015 | Two reviewers approve at once | One approval, one earning | M10 | supabase/tests/database/070-review-money-releases.test.sql | passing at database level (CI, Dec 11, 2026) |
| QA-016 | Double-click on payment release | One payment | M11 | e2e/m11-payments.spec.ts; supabase/tests/database/170-payments.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-017 | Paid data later invalidated | Auditable reconciliation | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-018 | Release spans protocol versions | Versions and units correct | M12 | packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-019 | Evidence still carries identifying metadata | Release blocked | M12 | packages/domain/src/release-v2.test.ts; supabase/tests/database/180-dataset-studio.test.sql | passing at database and unit level (local, Dec 14, 2026) |
| QA-020 | Incomplete run with useful observations | Exportable under the partial-data policy | M12 | supabase/tests/database/180-dataset-studio.test.sql; packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-021 | Drive copy fails | Original preserved | M13 | e2e/m13-storage.spec.ts; supabase/tests/database/190-storage-retention.test.sql; apps/worker/src/jobs/drive.test.ts | passing (local, Dec 15, 2026: e2e desktop-chromium + pixel-7, pgTAP, unit) |
| QA-022 | Archive restore fails | Deletion prevented and reported | M13 | e2e/m13-storage.spec.ts; supabase/tests/database/190-storage-retention.test.sql; apps/worker/src/jobs/drive.test.ts | passing (local, Dec 15, 2026: e2e desktop-chromium + pixel-7, pgTAP, unit) |
| QA-023 | Camera permission denied on iPhone | Usable fallback | M7 | e2e/m7-evidence.spec.ts | passing (local, desktop-chromium and pixel-7, camera refused; Dec 14, 2026) |
| QA-024 | Approved measurement corrected | Old, new, actor and reason traceable | M10 | e2e/m10-review.spec.ts; supabase/tests/database/160-review-controls.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-025 | Agreement amended mid-program | Correct versions and continuation rules | M5 | supabase/tests/database/100-manufacturers-agreements.test.sql | passing at database level (local, Dec 11, 2026) |
| QA-026 | Safety stop reached | Aborted for safety; verified incident earns the full rate | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-027 | Deposit agreed, program completes | Deposit offset correctly in the final payment | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-028 | Instrument file shows a temperature spike | Excursion flagged against the target | M9 | e2e/m9-instruments.spec.ts; supabase/tests/database/140-measurements-instruments.test.sql; apps/worker/src/jobs/instrument.test.ts | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-029 | Random evidence request expires unanswered | Run flagged for audit | M10 | e2e/m10-review.spec.ts; supabase/tests/database/160-review-controls.test.sql; apps/worker/src/jobs/schedule.test.ts | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-030 | Operator without earnings visibility | Contract values hidden | M11 | e2e/m11-payments.spec.ts; supabase/tests/database/170-payments.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-031 | Publish a real program without expert approval | Publishing blocked | M4 | e2e/m4-designer.spec.ts; supabase/tests/database/090-designer.test.sql | passing (CI, Dec 11, 2026) |
| QA-032 | Assign a program to an unqualified manufacturer | Blocked, or escalated with a second approver | M5 | e2e/m5-manufacturers.spec.ts; supabase/tests/database/100-manufacturers-agreements.test.sql | passing (local, desktop-chromium and pixel-7, Dec 11, 2026) |
| QA-033 | Design where site and treatment are fully confounded | Warning shown; acknowledgement required | M4 | e2e/m4-designer.spec.ts; supabase/tests/database/090-designer.test.sql | passing (CI, Dec 11, 2026) |
| QA-034 | Observation submitted after the late limit | Kept as unscheduled; the missed observation unchanged | M8 | e2e/m8-schedule.spec.ts; supabase/tests/database/130-schedule.test.sql; supabase/tests/database/060-work.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-035 | Invalidate a record that's in a delivered release | Affected releases and buyers identified; correction case opened | M12 | e2e/m12-dataset-studio.spec.ts; supabase/tests/database/180-dataset-studio.test.sql | passing (local e2e, pgTAP and unit, Dec 14, 2026) |
| QA-036 | Rebuild a release from its pinned source revisions | Files and checksums match the original manifest | M12 | e2e/m12-dataset-studio.spec.ts; apps/worker/src/jobs/release-v2.test.ts; supabase/tests/database/180-dataset-studio.test.sql; packages/domain/src/release-v2.test.ts | passing (local e2e, pgTAP and unit, Dec 14, 2026) |
| QA-037 | Release declared for AI training without that right | Blocked for that use | M12 | e2e/m12-dataset-studio.spec.ts; supabase/tests/database/180-dataset-studio.test.sql | passing (local e2e, pgTAP and unit, Dec 14, 2026) |
| QA-038 | Edit a locked model prediction after outcomes are recorded | Blocked; any new prediction is a separate record | M4 | e2e/m4-designer.spec.ts; supabase/tests/database/050-programs-contracts.test.sql | passing (CI, Dec 11, 2026) |
| QA-039 | Held-out evaluation records in a training release | Blocked, or allowed only with a recorded exception | M12 | supabase/tests/database/180-dataset-studio.test.sql; packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-040 | Deposit exceeds final verified earnings | Correct balance owed generated | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-041 | Agreement rate changes after a run was produced | Original rate kept for that run | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-042 | Connection lost during submission | Data kept; status shows "Saved on this device," not "Received" | M6 | e2e/m6-operator.spec.ts | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-043 | Operator signs out of a shared device with drafts | Next user can't see or submit them | M6 | e2e/m6-operator.spec.ts | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-044 | Manufacturer requests another company's evidence by storage path | Access denied | M7 | e2e/m7-evidence.spec.ts; supabase/tests/database/120-evidence-capture.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-045 | Non-approver calls payment approval through the API | Denied | M11 | supabase/tests/database/170-payments.test.sql | passing at database level (local, Dec 14, 2026) |
| QA-046 | Worker crashes after a job's side effects, before acknowledging | Retry doesn't repeat side effects | M1 | apps/worker/src/queue.integration.test.ts; apps/worker/src/runner.test.ts; supabase/tests/database/030-job-queue.test.sql | passing (CI on main, run 48652110763, Dec 10, 2026) |
| QA-047 | Calibration expires during an active program | Affected measurements flagged; new runs paused | M9 | e2e/m9-instruments.spec.ts; supabase/tests/database/140-measurements-instruments.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-048 | Sample destroyed during measurement | Later observations Not applicable, with reason | M6 | e2e/m6-operator.spec.ts; supabase/tests/database/110-runs-operator.test.sql | passing (local, desktop-chromium and pixel-7, Dec 14, 2026) |
| QA-049 | Confidential identifier inside an instrument attachment | Disclosure prevented; release blocked | M12 | packages/domain/src/release-v2.test.ts; supabase/tests/database/180-dataset-studio.test.sql | passing at database and unit level (local, Dec 14, 2026) |
| QA-050 | Admin tries to delete approved audit history | Blocked | M1 | supabase/tests/database/020-audit-log.test.sql | passing (CI on main, run 48652110763, Dec 10, 2026) |
| QA-051 | Two admins try to override a hard blocker (safety, agreement, data rights, equipment, hazardous-work personnel, storage) | No override path in the UI, API or database; assignment stays locked | M5 | e2e/m5-manufacturers.spec.ts; supabase/tests/database/050-programs-contracts.test.sql; supabase/tests/database/100-manufacturers-agreements.test.sql | passing (local, desktop-chromium and pixel-7, Dec 11, 2026) |
| QA-052 | Conditional requirement overridden | Allowed only with reason and second approver; recorded as an escalation | M5 | e2e/m5-manufacturers.spec.ts; supabase/tests/database/050-programs-contracts.test.sql; supabase/tests/database/100-manufacturers-agreements.test.sql | passing (local, desktop-chromium and pixel-7, Dec 11, 2026) |
| QA-053 | Synthetic program run verified and "earned" | Only a simulation-ledger entry; no real ledger entry, payable or payment; payment API refuses | M11 | e2e/m3-vertical-slice.spec.ts; supabase/tests/database/070-review-money-releases.test.sql | passing (CI, Dec 11, 2026) |
| QA-054 | Rate amended after a run is committed, before submission | The run keeps its locked terms unless a run-level amendment is accepted by both parties | M11 | supabase/tests/database/060-work.test.sql | passing at database level (CI, Dec 11, 2026) |
| QA-055 | Release rebuilt after the export generator is upgraded | Rebuilt with the pinned generator version; identical checksums; a newer generator means a new release version | M12 | packages/domain/src/release-v2.test.ts; apps/worker/src/jobs/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-056 | Same release built twice at different times | Byte-identical files; no build time inside data files | M12 | packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-057 | Records from one sample or batch assigned to both training and held-out | Blocked by the grouped-split rule | M12 | supabase/tests/database/180-dataset-studio.test.sql | passing at database and unit level (local, Dec 14, 2026) |
| QA-058 | Grouping set at manufacturer level; one manufacturer's runs on both sides | Blocked | M12 | supabase/tests/database/180-dataset-studio.test.sql | passing at database and unit level (local, Dec 14, 2026) |
| QA-059 | Production financial report or metrics run where synthetic records exist | Synthetic records excluded, and can't be included by configuration | M11 | supabase/tests/database/070-review-money-releases.test.sql | passing at database level (CI, Dec 11, 2026) |
| QA-060 | Held-out data released for training under a policy exception | That evaluation set is permanently marked compromised for that buyer and use; later evaluation releases to them are blocked or labelled | M12 | supabase/tests/database/180-dataset-studio.test.sql; packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-061 | Amendment pending while a run is in progress | Safety incidents, observations and time-sensitive measurements can still be recorded; only earnings and release eligibility wait | M5 | supabase/tests/database/100-manufacturers-agreements.test.sql | passing at database level (local, Dec 11, 2026) |
| QA-062 | Dependencies upgraded after a release was built | The pinned generator image still runs, and the reference rebuild matches the original checksums | M12 | packages/domain/src/release-v2.test.ts | passing at database and unit level (local, Dec 14, 2026) |
| QA-063 | Slack message generated for a submission or payment | Contains only codes, counts, amount (payments channel) and a login link; no evidence, measurements, objectives or personal data | M10 | e2e/m10-review.spec.ts; supabase/tests/database/160-review-controls.test.sql; apps/worker/src/jobs/notify.test.ts | passing (local e2e, pgTAP and worker, Dec 14, 2026) |
| QA-064 | Slack is down when an event happens | Notification job retries; Fieldbook work continues; no duplicate posts once Slack recovers | M10 | supabase/tests/database/160-review-controls.test.sql; apps/worker/src/jobs/notify.test.ts | passing at database and worker level (local, Dec 14, 2026) |
| QA-065 | Someone tries to approve data or payment from Slack | No approval path exists outside the app; links require login and the right role | M10 | e2e/m10-review.spec.ts; supabase/tests/database/160-review-controls.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-066 | Payment marked Released without proof of transfer or reference, or by a non-finance user | Refused | M11 | e2e/m11-payments.spec.ts; supabase/tests/database/170-payments.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-067 | Payment released | Manufacturer gets email and in-app notices and can confirm receipt or dispute | M11 | e2e/m11-payments.spec.ts; supabase/tests/database/170-payments.test.sql; apps/worker/src/jobs/notice-email.test.ts | passing (local e2e and pgTAP, Dec 14, 2026) |
| QA-068 | Synthetic program event | Posted only to #fieldbook-demo | M10 | e2e/m10-review.spec.ts; supabase/tests/database/160-review-controls.test.sql; apps/worker/src/jobs/notify.test.ts | passing (local e2e, pgTAP and worker, Dec 14, 2026) |
| QA-069 | Agreement requires an invoice and none is uploaded | Payment can't be approved | M11 | e2e/m11-payments.spec.ts; supabase/tests/database/170-payments.test.sql | passing (local e2e and pgTAP, Dec 14, 2026) |
