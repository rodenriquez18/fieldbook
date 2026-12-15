# Audit procedure (DRAFT for Rod's review)

> **Status: draft.** Gate 2 needs a written audit procedure (spec: Release gates). This draft
> describes how audits work in Fieldbook as built, using only what the spec and the app define.
> Every business decision is left as a **[Rod to decide]** blank. Nothing here is final until Rod
> approves it. Where it touches the agreement, the lawyer-reviewed agreement wins.

## 1. Purpose

No single control proves that data is real. Fieldbook aims for traceability, detection and accountability (spec: Review and verification). Audits check that what a manufacturer recorded matches what happened, starting with the first real pilot.

## 2. What can trigger an audit

| Trigger                                                                                     | How Fieldbook raises it                                                                              | Where it shows                                                                     |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A random evidence request expires unanswered                                                | Automatically: the run is flagged and an audit is opened (QA-029)                                    | Review page of the run; Slack (codes only)                                         |
| A run is picked for retained-sample re-testing                                              | Automatically when production is logged, if the program's share is set (1 in N runs)                 | The manufacturer's tasks ("Ship retained sample … to Datafield"); the run's audits |
| A reviewer sees a risk                                                                      | By hand on the review page: video call, site visit, retained sample or document check, with a reason | Review page of the run                                                             |
| High-risk flags (duplicates, gallery uploads, timing, typed scans, out-of-tolerance values) | The review queue is sorted by risk; the reviewer decides whether to open an audit                    | Review queue                                                                       |

- **[Rod to decide]** The retained-sample share per program, for example 1 in 10 runs (the spec's example). It's off by default.
- **[Rod to decide]** Which flag combinations always lead to an audit, for example any duplicate photo across companies.

## 3. Kinds of audit and how each is run

| Kind            | Steps                                                                                                                                                                                         | Evidence to keep                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Live video call | Agree a time with the manufacturer's contact. On the call, ask to see the named sample and its label, the storage area and the equipment used.                                                | A short written result on the audit; screenshots only if the agreement allows them |
| Site visit      | Visit the production and storage areas. Check samples against their labels and the recorded conditions.                                                                                       | Written result; photos taken with Fieldbook where possible                         |
| Retained sample | The manufacturer ships the picked sample with proof of shipment, uploaded to the task. Datafield or an independent lab re-measures it, and the results are compared with the recorded values. | The task's proof, the lab result attached to the audit result                      |
| Document check  | Request the document, for example a calibration certificate, through a checklist task with proof upload.                                                                                      | The task's proof                                                                   |

- **[Rod to decide]** Who runs each kind of audit: which Datafield role or which person.
- **[Rod to decide]** Where retained samples are shipped (Datafield's address or a named independent lab), and who pays the shipping.
- **[Rod to decide]** How far re-measured values may differ from the recorded ones before it counts as a finding, per variable or per program.
- **[Rod to decide]** How quickly a manufacturer must respond to an audit (for example to schedule a call or ship a sample).

## 4. Recording the result

1. Every audit is closed on the run's review page with a written result. Fieldbook won't close an audit without one, and audit history can't be deleted (QA-050).
2. If the audit finds a problem with recorded values, the reviewer marks the run _Needs correction_ or _Invalid_. Corrections keep the old value, the new value, who changed it and why.
3. If the run was already paid, Fieldbook opens a reconciliation item instead of changing history (QA-017).
4. If the run was already in a delivered dataset release, Fieldbook opens a correction case listing every affected release and buyer (QA-035).

## 5. Consequences

The agreement states the consequences of falsified data: repayment and termination (spec: Agreements and contracts). A failed audit doesn't by itself mean falsification. Missing or late responses, honest mistakes and fraud are handled differently.

- **[Rod to decide]** How a finding is escalated, and who decides that data was falsified.
- **[Rod and lawyer]** The exact contractual wording and process for repayment and termination.

## 6. Reporting

Each manufacturer's audit results feed its performance history (verified-run rate, correction rate, late or missed observations, audit results), which only Datafield can see.

- **[Rod to decide]** How often audit results are reviewed (for example monthly during the pilot), and by whom.

## 7. Review of this procedure

- **[Rod to decide]** The owner of this procedure and its review date (for example after the first pilot, then yearly).
