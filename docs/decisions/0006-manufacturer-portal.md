# 0006 Manufacturer portal: aligning Fieldbook with Ben's list

- **Status:** Accepted (Rod, Dec 15, 2026). Answers recorded in section 5.
- **Date:** Dec 15, 2026
- **Sources:**
  - Ben's "7. Manufacturer Portal" list (Slack, Dec 15, 2026);
  - the DetraPel dataset README (Oct 17, 2026), as the example of the data buyers want;
  - Rod's answers on payments: milestones **A** (add a separate production review), early close **B** (count only observations due before the close date).

## 1. What the DetraPel README tells us about the data

The archive buyers value is linked records: a formulation (wt% by stage, process steps, mixer and time), its batch tickets (formula versus actual charge per raw material, **supplier lot per raw material**, step instructions, **QC spec limits and measured results**), the test methods with revision dates, the SOPs, and the reasoning for each change. Fieldbook already captures targets versus actuals, observations over time, evidence, deviations and expert annotations. Three things would make a Fieldbook release look like the best part of that archive:

1. **A batch sheet** per run: ingredients with formula quantity, actual charged quantity, unit and supplier lot; step instructions; QC checks with limits and results. Today this is possible only as a free repeating table.
2. **Material lots** that link a run's ingredients to the inbound receipt they came from (and its certificate of analysis), so lineage is traceable as in the README's lot 046-23-1 example.
3. **Versioned SOPs and test methods** that runs cite, with revision dates, so a release can say which method version produced each value.

## 2. Ben's list against Fieldbook today

| Ben's item                                                                                                    | Fieldbook today                                                               | Gap                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Orders and SLAs**                                                                                           |                                                                               |                                                                                                                      |
| Accept or reject orders                                                                                       | Agreement acceptance and run commitment                                       | **Reject** an order with a reason                                                                                    |
| Review SLAs and new orders                                                                                    | Agreement terms, assignment and runs                                          | **SLA terms** (turnaround, observation windows) shown per order                                                      |
| Work orders: batch sheet, ingredients, processing instructions, parameters, approved equipment                | Production form with targets and actuals, guidelines, equipment qualification | **Structured batch sheet** (section 1), approved equipment per order                                                 |
| Notifications                                                                                                 | Slack for Datafield staff only                                                | **In-app notifications for manufacturers** (new orders, corrections, payments)                                       |
| Payments, including deductions if late or non-compliant with the SLA                                          | Ledger earned → confirmed, per-run and at-completion terms                    | Milestones (decided: A), early close (decided: B); **SLA deductions need Rod (4.1)**                                 |
| **Data**                                                                                                      |                                                                               |                                                                                                                      |
| Capture and upload data of all forms                                                                          | Every field type, photos, instrument files, offline outbox                    | Video (already on the open list)                                                                                     |
| Tenkara accepts or rejects uploaded data                                                                      | Data review: verify, needs correction, invalid                                | None                                                                                                                 |
| **Materials and logistics**                                                                                   |                                                                               |                                                                                                                      |
| Inbound material lead times and receipts; flag damaged material as non-conforming                             | None                                                                          | **Material receipts** with lot, quantity, expected and actual date, CoA, conforming or non-conforming with photos    |
| Download barcodes for testing                                                                                 | Sample QR labels to print                                                     | **Download** labels as PDF and PNG                                                                                   |
| Request supplies from us                                                                                      | None                                                                          | **Supply requests** to Datafield, tracked to delivery                                                                |
| Shipping details for outbound samples                                                                         | Custody events: shipped and received                                          | **Shipment record**: carrier, tracking, contents, destination                                                        |
| **Compliance hub**                                                                                            |                                                                               |                                                                                                                      |
| State registrations and certificates with expiry tracking                                                     | None (calibration certificates only)                                          | **Company documents** with type, number, issuer and expiry; reminders before expiry; qualification item on expiry    |
| Latest SOPs                                                                                                   | Guidelines per protocol version                                               | **SOP library** from Datafield, versioned, with acknowledgement                                                      |
| Monthly shipping and receiving logs                                                                           | Custody events                                                                | **Monthly log** per company: receipts and shipments, downloadable                                                    |
| Calibration records                                                                                           | Calibrations with certificate files                                           | None                                                                                                                 |
| IQ/OQ/PQ for new equipment                                                                                    | None                                                                          | **Qualification records** (IQ, OQ, PQ) per equipment item with files; equipment not qualified can't be used on a run |
| Equipment register: Tenkara-owned (maintained by us), partner-owned (maintenance logs), Tenkara-approved list | Equipment register with calibration                                           | **Ownership**, **maintenance logs**, **approved equipment list**                                                     |
| Equipment manuals with processing constraints per machine                                                     | None                                                                          | **Manuals** (files) and **constraints** (e.g. max batch size, temperature range) checked against targets             |
| **Support**                                                                                                   |                                                                               |                                                                                                                      |
| An assigned program manager as point of contact                                                               | None                                                                          | **Program manager** per assignment, shown to the manufacturer                                                        |

## 3. Build order (smallest useful steps first; each a small PR with tests)

1. Notifications for manufacturers, assigned program manager, reject an order.
2. Equipment: ownership, maintenance logs, manuals and constraints, IQ/OQ/PQ, approved equipment list.
3. Compliance hub: company documents with expiry, SOP library with acknowledgement, monthly logs.
4. Materials and logistics: receipts and non-conforming material, supply requests, shipments, label downloads.
5. Batch sheet and material lots (section 1), then the release format that exports them.
6. Payments: production review and milestones (A), early-close settlement (B), then SLA terms (after 4.1).

## 4. Decisions for Rod

1. **SLA deductions.** The spec ties pay to verified data, never to the outcome; it has no deductions. Ben asks for deductions when work is late or non-compliant.
   - **A.** Record the SLA and any breach (late, missed window, non-compliant) and show it, but leave deductions to a person: a payment approver records an adjustment with a reason, which the manufacturer sees. (Recommended: no invented rates.)
   - **B.** Automatic deductions by rule (e.g. X% per day late), with rates set per agreement. The rates and rules come from Rod.
   - **C.** No deductions in Fieldbook.
2. **Name.** Ben's list says "Tenkara"; the app and spec say "Datafield".
   - **A.** Keep "Datafield" in the app. (Recommended until told otherwise.)
   - **B.** Rename to "Tenkara" everywhere.
3. **Supplies.** Does Datafield ship raw materials or kits to manufacturers (so "request supplies" and "inbound receipts" include Datafield shipments), or only the manufacturer's own suppliers?
   - **A.** Both. (Recommended: the receipt record is the same.)
   - **B.** Datafield supplies only.
   - **C.** The manufacturer's own suppliers only.

## 5. Rod's answers (Dec 15, 2026)

1. **SLA deductions: A, and the app recommends the amount.** Fieldbook records the SLA and every breach. Each agreement can hold deduction rates set by Tenkara, and from them Fieldbook suggests a deduction. A payment approver decides and records any adjustment with a reason the manufacturer sees. Without rates there is no suggestion, so no amount is ever invented.
2. **Name: Tenkara.** Everything people read says Tenkara. Internal identifiers (organisation kind `datafield`, code `DATAFIELD`, role and function names) stay, and agreements already generated keep their frozen text. The contracting entity stays a placeholder until the lawyer and Rod confirm it.
3. **Supplies: both.** Tenkara ships kits and materials on request, and manufacturers also log receipts from their own suppliers. Both use the same receipt record.

## 6. How the batch sheet is built (step 5)

- **Recipe in the design.** `formula_ingredients` (key, name, unit, amount per batch, tolerance in
  percent, specification) and `process_steps` (numbered instruction, optional Tenkara-approved
  equipment) belong to the protocol version: locked when it is published, copied to new versions
  and templates, and part of what the expert approves (the approval hash includes them; versions
  without a recipe hash as before). A condition may set its own amount per ingredient
  (`design_conditions.formula`). QC checks are the production variables already in the design.
- **Charges with production.** `log_production` takes a charge for every ingredient: the amount
  charged and the lot, either a received lot (a `material_receipts` row of the same company, so the
  lineage reaches its certificate of analysis) or a typed lot. Non-conforming material can't be
  charged until Tenkara has resolved it. A charge outside tolerance needs a note.
- **Corrections, never edits.** `correct_batch_charge` supersedes a charge with a reason, sends the
  run back to review, and flags a correction after verification or payment, like a corrected
  measurement.
- **The sheet.** `/runs/[id]/batch-sheet` shows the work order before production and the filled
  sheet after; it prints or saves as PDF. Release export of charges and lots is the next PR.

## 7. Payments (step 6): Rod's answers and how they are built

Rod (Dec 15, 2026): milestones are **two fixed points**; Tenkara may set deduction rates for **all four
breaches** (late production, late or missed observations, data sent back for correction, a run found
invalid); a rate is a **percentage of the run's rate with a cap per run, every value set by Tenkara per
agreement**. Early close counts only observations due before the close date (B).

- **6a. Production review and milestones.** A data reviewer verifies a run's production (values,
  batch sheet, photos) as a review stage of its own (`review_production`), while observations
  continue; it never sets the outcome. Milestone terms (`payment_terms = milestones`) carry the
  production percentage (1 to 99) per agreement, locked onto each run at commitment. The percentage
  of the rate is earned and payable at the production review; final verification earns the rest
  (an incomplete run earns its pro-rata amount in total, and any excess milestone is voided and
  reconciled). A run found invalid voids what it earned. Pay never depends on the outcome.
- **6b. Early close.** A Tenkara admin closes one manufacturer's assignment early, with a close
  date (today or earlier) and a reason the manufacturer sees. Rule B: only observations due by the
  end of the close date, in the company's time zone, count; later ones not submitted become not
  applicable. Runs not produced are closed: they earn nothing, never start and no longer hold up
  settlement. Produced runs are reviewed as usual; once every run is settled, the earnings become
  payable less the rest of the deposit (a deposit above the earnings leaves a balance owed). A close
  date that would change an already-settled run's pay is refused.
- **6c. SLA breaches with suggested deductions.** An agreement may set, per breach, a percentage of
  the run's rate (late production per day after N days, each late or missed observation, each
  correction request, a run found invalid) and a cap per run; the terms are written into the text
  the manufacturer accepts, and a blank term suggests nothing. Breaches are computed from the records;
  observations made not applicable by an early close never count. A payment approver (two-step
  sign-in, no review in that assignment) records each deduction with a reason, up to the run's rate;
  it reduces what is payable, and the company owner sees it with the reason. No breach looks at the
  experiment's outcome.
