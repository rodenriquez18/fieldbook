# Program 000: synthetic demo program

> **SYNTHETIC.** Illustrative demo data, not a validated protocol and not real experimental
> results. Program 000 writes only to the simulation ledger, can never be paid, never enters a
> commercial release, and is excluded from production reports (spec: "Payments" > synthetic
> programs; QA-053, QA-059). It is deliberately in a different field from Sam's work (Program 001).

This document is the seed source for M3 (`supabase/seed/`). Sources: milestones-m0a-m3.md
("Program 000"), the spec's Build plan (M3) and Rod's Dec 9 decision: **seed the full 2 × 2
design; the M3 slice runs 1 condition, 1 run, 1 sample.**

Items marked **(demo choice)** are not stated in the milestone plan. They are made-up example values
for the synthetic demo only: nothing real depends on them, and Rod can change any of them later. Nothing here is a business fact about real partners, buyers or experts.

## Program

| Field                                   | Value                                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Code                                    | `000` (sample IDs `FB-000-R{run}-S{sample}`)                                                          |
| Name                                    | Coating durability under heat and humidity                                                            |
| Type                                    | `synthetic` (expert approval optional; labelled SYNTHETIC everywhere)                                 |
| Research objective (confidential table) | How cure temperature and humidity exposure affect the durability of a protective coating over 30 days |
| Hypothesis (confidential, demo choice)  | High humidity exposure causes blistering within 30 days, worse at the lower cure temperature          |

## Model prediction (locked before the first run)

| Field                 | Value                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| Provider / model      | `synthetic` / `synthetic-demo-model` (no real model was called)                                           |
| Prompt                | "Will a 100 µm protective coating on steel show blistering by day 30 under each condition?" (demo choice) |
| Configuration         | Recorded as `{}`, with a note that it is synthetic                                                        |
| Structured prediction | Every condition: "No blistering at day 30" = **yes**, confidence 0.8 (demo choice for confidence)         |
| Rubric version        | `demo-1`                                                                                                  |
| Locked                | Before run R001 is committed; timestamp and SHA-256 stored                                                |

The prediction is contradicted by the M3 run (blistering at day 7), which feeds the evaluation file.

## Variables

| Variable                     | Role        | Type and unit                  | Target / levels                   | Tolerance              | Expected range          | Recorded at                                                                       |
| ---------------------------- | ----------- | ------------------------------ | --------------------------------- | ---------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| Cure temperature             | Independent | number, °C                     | 25, 60                            | ± 2 °C (demo choice)   | 15-80 °C (demo choice)  | Production (target and actual)                                                    |
| Humidity exposure            | Independent | number, % RH                   | 50, 90                            | ± 5 % RH (demo choice) | 0-100 % RH              | Setup of storage (target and actual)                                              |
| Coating thickness            | Controlled  | number, µm                     | 100                               | ± 10 µm                | 60-160 µm (demo choice) | Production                                                                        |
| Substrate                    | Controlled  | single choice                  | Steel panel, 100 × 150 mm         | exact                  | —                       | Setup                                                                             |
| Blistering                   | Dependent   | yes/no plus density rating 0-5 | —                                 | —                      | 0-5                     | Every observation                                                                 |
| Adhesion rating              | Dependent   | integer rating 0-5             | —                                 | —                      | 0-5                     | Day 0 and day 30 (demo choice: treated as a destructive test, so not every check) |
| Gloss change                 | Dependent   | number, %                      | —                                 | —                      | -100 to 100 %           | Every observation                                                                 |
| Photo against reference card | Dependent   | photo                          | Label and reference card in frame | —                      | —                       | Every observation                                                                 |

Hard limits (blocked as impossible): negative thickness, RH below 0 or above 100 %, ratings outside 0-5.

## Design

Full factorial 2 × 2 = 4 conditions × 2 replicates = 8 runs, plus a control.

| Condition | Cure temperature                                                | Humidity exposure | Replicates |
| --------- | --------------------------------------------------------------- | ----------------- | ---------- |
| C1        | 25 °C                                                           | 50 % RH           | 2          |
| C2        | 25 °C                                                           | 90 % RH           | 2          |
| C3        | 60 °C                                                           | 50 % RH           | 2          |
| C4        | 60 °C                                                           | 90 % RH           | 2          |
| Control   | Coated panel, sealed, room conditions (demo example; see below) |                   | 1          |

**Control (decided Dec 10, 2026).** Rod: the control condition is not the same in every test or
with every manufacturer; it is decided case by case. So Fieldbook never hard-codes a control: the
designer defines it in each program's design (spec: Experiment designer, step 4), and it can be
assigned to every manufacturer so each site runs its own control batch. For this synthetic demo
only, the control is **a coated panel kept sealed at room conditions** (one example, not a rule).

**M3 slice:** only **C2 (25 °C, 90 % RH)** is run (demo choice: the condition most likely to
fail under the hypothesis), with 1 run (`R001`) and 1 sample (`S01`). The other conditions are
seeded as planned runs with no production logged.

## Sampling plan

| Sample group   | Samples per run | Container                 | Storage                                                       |
| -------------- | --------------- | ------------------------- | ------------------------------------------------------------- |
| Exposure panel | 1               | Steel panel, 100 × 150 mm | At the condition's humidity (50 or 90 % RH), room temperature |

## Observation schedule

| Day | Window  | Late limit          | Measured                                  |
| --- | ------- | ------------------- | ----------------------------------------- |
| 0   | ± 1 day | 2 days after window | Blistering, adhesion, gloss change, photo |
| 7   | ± 1 day | 2 days              | Blistering, gloss change, photo           |
| 14  | ± 1 day | 2 days              | Blistering, gloss change, photo           |
| 30  | ± 1 day | 2 days              | Blistering, adhesion, gloss change, photo |

Photography protocol: the sample's QR label and the grey/colour reference card in frame; plain
background; fixed angle and distance; diffuse light, no flash glare.

## Acceptance and safety

- **Successful:** no blistering and adhesion ≥ 4 at day 30.
- **Failed:** any blistering, or adhesion < 4 at day 30.
- **Safety stop:** solvent odour or fumes beyond normal: stop and report an incident.

## Synthetic parties (fixtures)

No real company, person or email. Emails use the reserved `example.test` domain.

| Party                    | Value                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Manufacturer             | "Synthetic Coatings Partner" (code `MFR-001`), time zone Asia/Manila (demo choice)                                        |
| Company owner / operator | "Demo Owner" `owner@mfr-001.example.test` / "Demo Operator" `operator@mfr-001.example.test`                               |
| Datafield staff          | "Demo Designer", "Demo Reviewer", "Demo Expert" (expert profile marked synthetic), `@datafield-demo.example.test`         |
| Qualification            | Passed; every hard blocker satisfied; no overrides                                                                        |
| Agreement                | Synthetic, accepted by Demo Owner; terms: at completion, USD, rate 1,000.00 per run (demo choice; simulation ledger only) |

## M3 demo story (expected data)

| Step                | Record                 | Values                                                                                                                                                                                                                           |
| ------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production          | R001, condition C2     | Cure temperature target 25, actual 26 °C (within tolerance); thickness target 100, actual 104 µm; humidity target 90, actual 91 % RH                                                                                             |
| Sample              | `FB-000-R001-S01`      | Label printed and scanned; stored at 90 % RH                                                                                                                                                                                     |
| Day 0               | Scheduled observation  | Blistering no (0); adhesion 5; gloss change 0 %; photo                                                                                                                                                                           |
| Day 7               | Scheduled observation  | Blistering **yes, density 2**; gloss change -12 %; photo                                                                                                                                                                         |
| Data review         | Run R001               | **Verified**                                                                                                                                                                                                                     |
| Expert verification | Annotations            | Observed fact: "Blistering at day 7" (linked to the day 7 photo); Hypothesis: "Moisture ingress at 90 % RH" (confidence medium)                                                                                                  |
| Outcome             | Run R001               | **Failed** (confirmed by the expert); styled as information, not an error                                                                                                                                                        |
| Money               | Simulation ledger only | Earned, then simulated payable; no real ledger row; the payment API refuses (QA-053)                                                                                                                                             |
| Release             | Synthetic-labelled     | README, protocol.json, experiments.csv, samples.csv, observations.csv, evidence/, model_predictions.json, data_dictionary.md, quality_report.md, manifest.json (SHA-256); rebuilding gives identical checksums (QA-056 baseline) |

**How long a run lasts is decided case by case** (Rod, Dec 10, 2026): each program's designer sets
its observation days, window and late limit (spec: Experiment designer, step 6). Program 000 uses
day 0, 7, 14 and 30 as one example.

**Completing the demo run.** The spec counts a run as Verified only when its data is complete, so
the M3 seed uses a simulated clock: after the day 7 failure it also records synthetic day 14 and
day 30 observations (blistering persists; adhesion 2 at day 30), all marked SYNTHETIC. The run
then completes and is verified by the spec's own rules, with no rule bent for the demo. This
applies to synthetic programs only; real runs always wait for real time.
