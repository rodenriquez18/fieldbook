# Fieldbook — Product & Technical Plan

Frozen Dec 10, 2026 · Owner: Rod (Datafield Operations)

**Version 3.2, frozen for implementation on Dec 10, 2026.** This is the single authoritative specification for Fieldbook, and it passed its fourth independent review. No further planning revisions: later changes come only from building, testing and real-world validation, and each one is recorded in the revision history. If any other note disagrees with this document, this document wins.

## Summary

Fieldbook is the physical-world experimentation platform that lets Datafield turn a network of partner manufacturers into a reliable source of proprietary experimental data. **The app is not the product. The data it produces is.**

**What it does:**

- Designs controlled experiments: what is changed, what is held constant, what is measured, and what an AI model predicted would happen.
- Assigns experiment runs to partner manufacturers under a signed agreement.
- Tracks every physical sample with a QR label from production through weeks of observation.
- Captures planned versus actual conditions, measurements, instrument files, photos and video at the point of work.
- Verifies the data through automated checks, AI-assisted flags, human review and expert judgment.
- Pays manufacturers for **trustworthy data, not successful experiments**. A well-recorded failure is paid, and often the most valuable result.
- Packages verified results into versioned, buyer-ready dataset releases.

**Who it serves:**

| Stakeholder | Role | What they get |
| --- | --- | --- |
| Partner manufacturers | Data producers | Paid work with clear instructions and visible earnings |
| Datafield | Program orchestrator | A repeatable pipeline from experiment design to sellable data |
| AI labs, enterprises, researchers | Paying customers | Expert-verified physical-world datasets, evaluations and training data |

**Positioning:** physical-world experimentation infrastructure for a new data revenue line. It is not a manufacturing productivity tool.

**Two deliverables, kept separate:** **Fieldbook** is the reusable platform. **Program 001** is the first data program it would run and sell. Fieldbook shows the infrastructure problem is solved, and Program 001 shows what Datafield would actually sell. Program 001's specifics come from Sam's research and a real buyer's needs (see Program 001).

**Version 3.1 adds:**

- mandatory expert approval for real programs
- manufacturer qualification
- experiment design warnings
- unscheduled observations
- dataset recall and correction
- locked, reproducible model predictions
- graded expert annotations
- a data rights review before any commercial release
- financial edge cases
- a clear split between saved-on-device and received
- an early end-to-end vertical slice in the build plan

## Why we are building it

Ben named longitudinal workflows as the product line he is most bullish on. He also named its hardest problem: getting manufacturers to record data adequately and tying their payment to it. Fieldbook exists to solve exactly that.

**Ben's three horizons (Dec 3 meeting):**

| Horizon | Product line | Ben's concern |
| --- | --- | --- |
| Short term | Corpora and datasets | Crowded market, margins already falling |
| Medium term | RL environments and evals | Labs will automate it with synthetic data |
| Long term | Longitudinal workflows | The moat: real-world outcomes models can't produce themselves |

**Why physical data is defensible:** a model can propose a formulation or predict an outcome. It can't run the batch in a factory and see what the product looks like 30 days later. Datafield can, through a paid partner network.

**The problems Fieldbook solves:**

- Manufacturers keep basic batch records; their production controllers (PLCs) don't capture most of what a research buyer needs.
- The most important outcomes appear weeks later, and nobody is assigned to observe them.
- Factories record differently: different units, names, missing fields, unlabelled containers.
- Paying per batch without verification means paying for data we can't sell, and paying only for "good" results rewards hiding failures.

**What Ben's numbers mean, and don't mean:** he estimated about $10K per batch, 30–50 experiments per finding, $300–500K cost and a $1.5–2M sale. He also said pricing hasn't been discussed with any lab. These are a thesis, not validated demand, and this spec treats them that way.

**Why build rather than use existing tools:**

- Form tools (Google Forms) can't enforce protocols, track samples or schedule observations, and they don't tie pay to verified data.
- Lab software (LIMS, ELN) is built for one in-house lab, not a paid network of outside factories that produce commercial datasets.
- Sensor startups such as ProSense capture machine data but not the experiment, the samples, the payment or the dataset. Fieldbook can ingest their files.

## What we sell

The buyer receives a versioned dataset release: verified experimental conditions, longitudinal outcomes, evidence, expert annotations and, where relevant, what an AI model predicted versus what actually happened. A CSV is only a format; the release package is the product.

**Three products from one experiment program:**

| Product | What the buyer gets | Typical buyer use |
| --- | --- | --- |
| Physical-outcome dataset | Conditions, samples, observations, measurements, evidence | Research, fine-tuning, enterprise process models |
| Evaluation set | Model predictions vs. verified outcomes, scored | Benchmarking how well models reason about physical processes |
| Expert-annotated training data | Expert explanations of why outcomes happened | Training data on causal reasoning |

Which of these a buyer wants must be confirmed with them. Ben's proposals to OpenAI and Anthropic are the first place to check what format they expect.

**The release package:**

```
datafield-release-{program}-{version}/
├─ README.md               research objective, overview, how to use
├─ license.md              permitted uses and restrictions
├─ manifest.json           every file with version and SHA-256 checksum
├─ protocol/               protocol.json for each version used
├─ experiments.csv         one row per run: target and actual conditions, outcome
├─ samples.csv             sample-to-run relationships, storage conditions
├─ observations.csv        longitudinal observations, one row per sample per check-in
├─ measurements/           raw instrument and time-series files
├─ evidence/               approved photos and video (metadata scrubbed)
├─ expert_annotations.json expert interpretations, linked to runs and samples
├─ model_predictions.json  model, version, prompt, prediction, verified outcome
├─ data_dictionary.md      every field: definition, unit, method, allowed values
└─ quality_report.md       what's included, excluded and why; known limitations
```

**The model-failure link:** a program can start from a documented model failure. We ask one or more models to predict the outcome and record everything needed to reproduce the prediction (see Experiment designer). The prediction is **locked before the first run is produced**. We then run the experiment, record the verified outcome, and add an expert's account of any gap. A prediction recorded after an outcome is known can never be used to score that run. Programs can also start from a researcher's own question; the prediction record is then optional.

**For the Programathon:** a clearly labelled synthetic example release, generated by the real export pipeline from demo data, shows exactly what a buyer would receive.

## Program 001: the first data program

Fieldbook is the platform; Program 001 is the first data program it would run and sell. Its scientific and commercial details must come from Sam's research, a qualified expert and a real buyer. This section holds the structure, not invented answers.

| Element | What it must define | Status |
| --- | --- | --- |
| Research question | What we're trying to learn, e.g. how processing conditions change the stability of a product class | Pending Sam |
| Target AI capability | What models currently get wrong, e.g. predicting whether a formulation survives process changes | Pending Sam and a baseline model test |
| Model baseline | Locked predictions from at least two models before any run is produced | After the protocol is set |
| Protocol | Variables, levels, replicates, controls, observation schedule, instruments, acceptance and safety criteria | Pending Sam and expert approval |
| Manufacturer network | Qualified partners, sites, capacity | Pending qualification |
| Estimated cost | Runs × rate, plus review, expert time, shipping and re-testing | Pending protocol |
| Buyer deliverable | Which products (outcome dataset, evaluation set, annotated training data), format and license | Pending Ben and the buyer |
| Data rights | Uses the manufacturers allow: training, evaluation, redistribution, sublicensing | Pending legal |

**Relationship with Sam's work:** Sam confirmed on Dec 4 that her proposal needs this kind of data capture but doesn't build it. The two work in tandem. Program 001 will be built on her protocol only with her agreement and credit.

**For demos:** a synthetic Program 000 in a different field (coating durability under heat and humidity) is used everywhere. It's labelled synthetic, can never enter a commercial release, and stays clear of Sam's pitch.

## Glossary

These terms mean exactly one thing everywhere in this spec, the code, the database and the app.

| Term | Meaning |
| --- | --- |
| Program | A research effort with one objective, e.g. "Emulsion stability under process stress" |
| Protocol version | A locked snapshot of a program's design, fields and instructions. Runs follow exactly one version |
| Variable | Something defined in the protocol, with a role: independent, controlled, dependent or observed |
| Independent variable | Deliberately changed between runs (e.g. mixing speed) |
| Controlled variable | Deliberately held the same (e.g. batch size) |
| Dependent variable | An outcome being measured (e.g. phase separation) |
| Design condition | One planned combination of independent-variable target values (e.g. 800 RPM at 60 °C) |
| Replicate | A repeat run of the same design condition |
| Assignment | Runs allocated to one manufacturer under one agreement |
| Run | One physical production batch made for one design condition |
| Target value | What the protocol asked for |
| Actual value | What really happened, always recorded separately from the target |
| Deviation | A difference between target and actual beyond the protocol's tolerance, or any departure from instructions |
| Sample | One labelled container from a run, with its own storage conditions and observation history |
| Observation | A scheduled check of a sample (day 0, 7, 14, 30…) |
| Measurement | One recorded value, manual or from an instrument file |
| Evidence | A photo, video or file supporting a measurement or observation |
| Experiment outcome | What happened to the product: successful, partially successful, failed, aborted for safety, inconclusive |
| Data quality status | Whether the record can be trusted: pending review, needs correction, verified, incomplete, invalid |
| Expert annotation | A qualified reviewer's interpretation of why an outcome happened |
| Model prediction | What an AI model said would happen, with model, version and prompt |
| Earning | Money a run has earned once its data is verified |
| Payment | Money actually released to a manufacturer under the agreement's terms |
| Dataset release | A versioned, checksummed package of verified data delivered to a buyer |

## How the pieces fit

```
Research program (objective, hypothesis, model prediction)
  -> Protocol version (variables, design conditions, schedule; locked)
  -> Assignment and agreement (runs given to one qualified manufacturer, signed)
  -> Run (one batch; target vs actual conditions)
  -> Samples (QR-labelled containers with their own history)
  -> Observations (day 0, 7, 14, 30 for every sample; plus unscheduled)
  -> Measurements and evidence (values, instrument files, photos, video)
  -> Review (data quality first, then expert verification)
       -> Earnings and payments (verified data earns, any outcome)
  -> Dataset release (versioned, anonymised, checksummed)
Pay and export follow data quality, never the experiment outcome.
```

Each step depends on the one above it, so every value in a release can be traced back to the sample, run, protocol version and research objective it came from. Review feeds two things: the manufacturer's earnings and the dataset.

## Users, roles and access

Access is invite-only, and a person can hold several roles. Roles come from memberships, not from one field on the user. Each role sees only what it needs.

| Role | Belongs to | Can do | Can see |
| --- | --- | --- | --- |
| Admin | Datafield | Invite companies, set terms, issue agreements, manage users | Everything except what requires a second approver |
| Program designer | Datafield | Design programs and protocols, write guidelines, build datasets | All programs, including confidential fields |
| Data reviewer | Datafield | Check data quality, request corrections, verify records | Records in assigned programs |
| Expert reviewer | Datafield or contracted expert | Scientific verification and annotations | Records and confidential objective of assigned programs |
| Payment approver | Datafield | Approve payments (never their own reviews); finance records the release | Payments and the agreements behind them |
| Company owner | Manufacturer | Sign agreements, invite operators, see company earnings, reassign work | Their company only |
| Supervisor | Manufacturer | Reassign tasks, review operators' drafts before submission | Their company's runs |
| Operator | Manufacturer | Log runs, label samples, complete observations, report incidents | Their company's assigned work only |

**Memberships:** a user can belong to more than one organisation (e.g. a contracted expert), and holds a set of roles within each. One user can be both admin and reviewer at Datafield, but **the same person can never review and release payment on the same run** (separation of duties).

**Invite-only access:**

1. Public sign-up is switched off. Only the server creates invites.
2. An invite is single-use, bound to one email address and one organisation, and expires after 7 days. The token is stored only as a hash.
3. Datafield invites the company owner. The owner (or Datafield) invites supervisors and operators into that company only.
4. Login after that is by magic link to the same email. Internal admins and payment approvers must also use multi-factor authentication.
5. Disabling a user takes effect immediately. Every request checks that the account and membership are still active, and their sessions are revoked.

**What manufacturers never see:** other manufacturers, the program's research objective and model-failure record, buyer identities, dataset prices, and other companies' rates.

**Earnings visibility (resolves REQ-16):** by default only company owners see contract values and earnings. The owner can switch on earnings visibility for their operators.

**Expert reviewers:** each expert has a profile recording their qualifications (field, degree or role, years of relevant experience), any conflicts of interest, and the program types they may approve. Approvals and sign-offs are recorded against that profile.

**Finance (added Dec 10):** a Datafield role that records payments made outside the app. Finance uploads proof of transfer and the payment reference, and sees payments, agreements and invoices. It can't review data or approve payments.

## Statuses: outcome vs. data quality

Every run carries two independent statuses: what happened to the product, and whether the record can be trusted. Earnings and export depend only on data quality, never on whether the experiment "worked." A well-recorded failure is paid in full.

**Experiment outcome** (the operator proposes it; a reviewer or expert confirms it):

| Outcome | Meaning |
| --- | --- |
| Successful | Product met the protocol's acceptance criteria at every observation |
| Partially successful | Met some criteria, failed others |
| Failed | Did not meet acceptance criteria, e.g. separated on day 7 |
| Aborted for safety | Stopped because a safety stop condition was reached, with an incident report |
| Inconclusive | Evidence can't establish the outcome either way |

**Data quality status, with the rules for earnings and export:**

| Status | Meaning | Earns? | In dataset? |
| --- | --- | --- | --- |
| Draft | Being entered; not submitted | No | No |
| Pending review | Submitted, awaiting data review | Not yet | No |
| Needs correction | Reviewer asked for a specific fix | Not yet | No |
| Verified | Complete, traceable, protocol-adherent or deviations documented, reviewed | Yes, full rate | Yes |
| Incomplete | Verified, but some required observations are missing | As the agreement's partial-data terms say | Yes, labelled partial, under the release's partial-data policy |
| Invalid | Can't be trusted: wrong sample, fabricated, unverifiable | No | No; listed in the quality report with the reason |

**Rules that make this work:**

- **Outcome never affects pay.** Failed, inconclusive and aborted-for-safety runs earn the same as successful ones when their data is verified. Nobody is rewarded for hiding a failure or for continuing an unsafe experiment.
- **Deviations don't make data invalid.** Actual values are always recorded, so a run that drifted from its target is still true data about what actually happened. It is labelled "off-design," kept, and exported with its deviations. A designer may mark specific deviations as "protocol-breaking" (for example the wrong ingredient), which moves the run to Invalid for that design.
- **Expert verification** is mandatory for every real program: a run needs both data review and expert sign-off before it counts as Verified. It's optional only for drafts, synthetic demos and internal tests, whose data can never be sold.
- **Completeness percentage** is a progress indicator for operators and dashboards only. It never decides pay or export on its own.

**Validation (resolves REQ-01):** the app blocks only values that are malformed or physically impossible, such as missing units, wrong type, negative mass or a percentage over 100. Values outside the protocol's expected range are always accepted, need a short note, and are flagged for review. Extreme values are often the point of the experiment.

**Observation statuses:** Upcoming · Due · Overdue · Submitted · Needs correction · Verified · Missed · Not applicable (e.g. the sample was used up). A late submission is accepted up to a late limit the designer sets (default 2 days past the window). It's flagged, and once verified it counts normally (resolves REQ-07). After the late limit the scheduled observation stays Missed for good, and the run becomes Incomplete unless that observation was marked optional.

**Unscheduled observations:** data is never refused just because a schedule slot has passed. An operator can record an unscheduled observation of any active sample at any time, for example a check on day 18 after day 14 was missed, or a change noticed on day 10. It carries its real timestamp and true day offset, goes through the same review, and is exported labelled "unscheduled." It never replaces or fills a missed scheduled observation (QA-034).

## Experiment designer

Programs are designed as experiments, not forms. The designer states what is changed, what is held constant, what is measured and what a model predicted. Fieldbook then generates the runs, the operator forms, the sample labels and the observation schedule from that design.

**Who designs:** Datafield designers build every program, so data from different factories can be combined. Manufacturers can propose a field through "Request a field." For any real program, a qualified expert must approve the design before it can be published (see Program types and expert approval below).

**The designer works through eight steps:**

1. **Research objective** (confidential, never shown to manufacturers): research question, hypothesis, target AI capability, intended commercial use.
2. **Model prediction** (required for evaluation products, otherwise optional): provider, exact model identifier, date and time, system instructions, exact prompt, the context and tools the model had, configuration (temperature, seed where supported), full response, a structured prediction per design condition (e.g. "stable at day 30: yes") with confidence where given, and the evaluation rubric version. Predictions are \*\*locked\*\* with a timestamp and checksum before the first run is produced. A later prediction becomes a new record and can't score runs already started (QA-038).
3. **Variables:** each gets a role (independent, controlled, dependent, observed), data type, unit, measurement method, required equipment, target or levels, tolerance, expected range, and the stage where it's recorded (setup, production or observation).
4. **Design matrix:** list the levels of each independent variable. Fieldbook generates the design conditions (all combinations, or a subset the designer picks), plus a control condition, and creates the planned runs with their target values. The designer sets replicates per condition and spreads conditions across manufacturers, so the same condition at two factories reveals site effects. Run order can be randomised.
5. **Sampling plan:** samples per run, container type, and storage conditions per sample group (for example room temperature, 40 °C accelerated, refrigerated).
6. **Observation schedule:** days after production (0, 7, 14, 30…), the window and late limit, which dependent variables are measured at each, and the photography protocol for each.
7. **Acceptance and safety:** what counts as success or failure for each dependent variable, and the safety stop conditions that tell an operator to stop and report.
8. **Review and publish:** Fieldbook checks the design (every independent variable has at least 2 levels, every dependent variable is observed at least once, units are set). Design warnings are resolved and, for real programs, expert approval is given. Publishing then locks the version.

**Example (illustrative, not a validated protocol):**

| Variable | Role | Target / levels | Recorded |
| --- | --- | --- | --- |
| Mixing speed | Independent | 400, 800, 1,600 RPM | Production, target and actual |
| Process temperature | Independent | 40, 60, 80 °C | Production, target and actual |
| Batch size | Controlled | 5 kg ± 0.1 | Setup |
| Container type | Controlled | Glass jar 250 ml | Setup |
| Phase separation | Dependent | Yes/no plus layer height (mm) | Each observation |
| Viscosity | Dependent | cP, measured by viscometer | Day 0, 14, 30 |
| Colour change | Dependent | Photo against reference card plus rating | Each observation |

**Field types (all in scope):** number with unit · text · single choice · multiple choice · yes/no · date/time · repeating table (e.g. formulation with ingredient, supplier, lot and % that must total 100) · photo · video · instrument file · conditional field (shown only if another answer matches).

**Units:** every number field has one standard unit from a built-in catalogue (mass, volume, temperature, speed, time, pressure, viscosity, pH, percent). Operators can enter an allowed alternative unit. Fieldbook converts it and stores both the original entry and the converted value.

**Versioning:** a published version never changes. Edits create a new version that applies to new runs only, and existing runs keep theirs. Datasets record which version every run followed.

**Templates:** any program can be saved as a template, and the preview shows exactly what an operator will see on a phone.

**Program types and expert approval:** every program has a type, and the type decides what approval it needs.

| Program type | Expert approval | Can its data be sold? |
| --- | --- | --- |
| Draft | Not needed while drafting | No |
| Synthetic demo | Optional; labelled synthetic everywhere | Never |
| Internal test | Optional | Never |
| Real experiment | **Mandatory before publishing** (QA-031) | Yes, after release sign-off |
| Significant amendment to a real program | **Re-approval required**: changes to variables, levels, methods, acceptance or safety criteria, or the schedule | — |
| Commercial dataset release | **Scientific sign-off mandatory** | — |

Each approval records the expert, their qualifications, the date, the exact protocol version, what was approved, and any limitations the expert noted.

**Design warnings:** Fieldbook checks the design for obvious risks and warns the designer. These checks catch common mistakes; they don't prove the design is scientifically sound, which is why expert approval exists.

- **Site confounded with treatment:** each condition runs at only one manufacturer, so a site difference could look like a treatment effect (QA-033). Fieldbook suggests a balanced allocation, with every condition at every site.
- **Unbalanced allocation:** sites get very different numbers of runs per condition.
- **Too few replicates:** fewer than the default 3 per condition. An expert can approve fewer, with a reason.
- **No control condition.**
- **Variables that always move together:** two independent variables change together in every condition, so their effects can't be separated.
- **Unobserved outcome:** a dependent variable isn't measured at any observation.

Each warning must be acknowledged by the designer with a reason, and the expert sees every acknowledged warning when approving.

## Samples and chain of custody

Every physical container gets a unique ID and a QR label when it's created. Every observation starts by scanning that label, so evidence can't be attached to the wrong product.

**Sample ID format:** `FB-{program}-R{run}-S{sample}`, for example `FB-001-R003-S01`. IDs are generated by the server, never typed by hand, and never reused.

**How it works:**

1. When a run's production is logged, Fieldbook creates its samples from the sampling plan (for example 3 containers: room temperature, 40 °C, refrigerated).
2. The operator prints the labels from the app (a printable PDF sized for standard label sheets or a label printer) and sticks them on the containers. The label shows the sample ID, QR code, program, run, storage condition and next observation date. It never shows the manufacturer's name or research details.
3. The operator scans each label to confirm it's attached. A sample isn't active until it has been scanned once.
4. The operator records where each sample is stored and confirms the storage condition.
5. At each observation the operator scans the sample first, and the app opens the right observation form. If they scan a sample that belongs to another run or isn't due, the app says so before anything is recorded.

**Each sample keeps its own record:** parent run, creation time, container, storage location and condition, every observation, every scan (who, when), and its status: active, consumed, destroyed, lost or transferred.

**Chain-of-custody events** are recorded for every handling step: created, labelled, moved, sub-sampled (split into a child sample with its own ID), shipped to Datafield or a lab, received, consumed and disposed. Each event records who, when and why.

**Fallbacks:** if a label is damaged, a supervisor reprints it, and the reprint is logged. If the camera can't scan, the operator can type the ID, which is flagged for review.

## Operator experience

Operators should feel they're working through a short list of assigned tasks, not using research software. The app is built for accurate capture at the point of work, on a phone or tablet, on a factory floor. There's no target time per task, because a production run can need entries across a whole day.

**Home screen ("Today's work"):**

- Counts for due today, overdue and needs correction.
- A large **Scan a sample** button that opens the right task.
- The task list: each item shows the run or sample, what's needed and its due date. Corrections show the reviewer's exact instructions.
- Earnings, for company owners (and operators, if the owner allows it).
- Bottom navigation: Home · Tasks · Samples · Account.

**Logging a production run:**

1. Open the assigned run. The design condition's targets are pre-filled and read-only (for example "Target mixing speed: 800 RPM").
2. Enter the actual value beside each target. Fieldbook compares it against the tolerance and asks for a short explanation when they differ (a deviation).
3. Fill the formulation table, record equipment used, and attach any instrument log files.
4. Take the required photos and videos with the in-app camera.
5. Create and print sample labels, then scan each one.
6. Submit. If the program has a supervisor step, it goes to the supervisor first; otherwise it goes straight to review.

**Working reliably:**

- **Drafts save automatically** every few seconds, stored per user and hidden from anyone else who signs in on the same device (see below).
- **Media upload queue:** captured photos and video are kept on the device until the server confirms receipt, with visible progress and retry. The app warns before you leave with uploads pending.
- **Every submission is idempotent:** each carries a unique request ID, so a double tap or a retry never creates duplicates.
- **Plain language and big touch targets:** at least 44 px, a number keypad for numbers, and units always shown beside fields.

**Saved on the device vs received by Datafield:** operators always see exactly where their work stands. A record counts as received only when the server has confirmed every field and every file.

| State shown | Meaning |
| --- | --- |
| Draft | Being filled in; only on this device |
| Saved on this device, waiting to send | Complete, queued; not yet received by Datafield |
| Sending (with progress) | Uploading now |
| Received by Datafield, with time | Server has confirmed all data and files; safe to leave |
| Needs correction | A reviewer asked for a fix |

If the connection drops mid-submission, the record falls back to "Saved on this device" with nothing lost, and retries automatically (QA-042). When the device is online it reports how much unsent work it holds, so supervisors can see a phone with unsent work before it's lost.

**Shared devices** (common with factory tablets):

- Each user's drafts and queued work are stored separately and can't be seen by the next person who signs in (QA-043).
- Signing out with unsent work shows a warning. The work stays queued for that user only and sends the next time they sign in on that device.
- Drafts never submitted expire after 14 days. Queued, completed work never expires silently. It stays until sent, or until a supervisor resolves it.

Onboarding includes a device and connectivity check (see Manufacturer qualification), so these problems are found before the first real run.

**Incidents and safety:** a **Report an incident** button on every run screen. When a safety stop condition is reached, the operator stops, files an incident (what happened, photos, actions taken), and the run becomes "Aborted for safety." Verified incident records earn the full run rate, so stopping is never penalised.

**Supervisor tools:** reassign a task when someone is absent, review an operator's draft before it goes to Datafield, and reprint labels.

**Languages:** the interface text is externalised from day one, so translations can be added without code changes. English ships first; other languages follow the first non-English partner.

## Interface design

Fieldbook should look like a precise working instrument built by people who understand factories and labs, not like a generated template. It should be calm and information-dense where Datafield staff work, and large, simple and high-contrast where operators work on phones and tablets.

**Visual direction: "technical document."** Warm off-white paper background, near-black ink, thin rules instead of shadows, one functional accent colour, and status colours used only for meaning. It should feel like a well-made lab notebook or engineering drawing.

**Typography:** IBM Plex Sans for the interface, and IBM Plex Mono for sample IDs, codes, measurements and timestamps. Both are open source and self-hosted. Use a small type scale (12, 14, 16, 20, 24 px), 16 px minimum for inputs on phones (so iPhones don't zoom in), tabular figures for every number, and units in a lighter weight beside values.

**What to avoid (the typical generated look):** purple or blue gradients, gradient text, glassmorphism, emoji used as icons, heavy shadows and very rounded cards everywhere, marketing-style heroes inside the app, untouched component-library defaults, too many colours, decorative icons with no label, and spinners where a skeleton or real state belongs.

**Layout by device:**

| Device | Navigation | Tables | Forms |
| --- | --- | --- | --- |
| Phone (360–430 px) | Bottom tab bar (Home, Tasks, Samples, Account) | Each row becomes a compact stacked record row (ID, key value, status), not a wall of cards | One column, 48 px inputs, unit inside the field, number keypad, sticky bottom action bar, target shown beside actual |
| Tablet (768–1024 px) | Collapsible side rail | Priority columns only, sticky first column, horizontal scroll for the rest | Two columns where fields pair naturally |
| Desktop (1280 px +) | Left navigation | Full tables: sticky header, right-aligned numbers, monospaced IDs, sortable | Multi-column with inline validation |

**Rules:**

- A 4 px spacing grid, small corner radius (4–6 px), and 1 px borders instead of shadows.
- Status colours carry meaning only. A **Failed** experiment outcome isn't an error; it's valid data, so it's shown in a neutral informational style. Red is reserved for data-quality problems (Invalid, Needs correction) and safety.
- One icon set (Lucide), used sparingly and always with a text label on operator screens.
- Factory-ready: touch targets at least 44 px (48 px for primary actions), no hover-only actions, contrast at WCAG AA everywhere and AAA on operator screens, readable in bright light.
- Motion is minimal and functional (150 ms or less) and respects reduced-motion settings.
- Every screen has designed empty, loading (skeleton), error and offline states.
- Accessibility to WCAG 2.2 AA: visible focus, labelled controls, screen-reader text.
- Light theme first; dark theme later only if users ask.

**How design quality is checked:** every UI pull request includes Playwright screenshots at 375, 768 and 1280 px widths, and the PR template has a design checklist covering the rules above. The base components (shadcn/ui) are restyled through design tokens, never used with their defaults.

## Evidence capture

Fieldbook is a web app on Vercel that works on phones, tablets and desktops, with no App Store or Play Store. Photos and video are captured in the app under a standard photography protocol. They're checked for quality before acceptance, and kept as unmodified originals.

**Devices:**

- Responsive layouts are designed and tested at phone (360–430 px), tablet (768–1024 px) and desktop (1280 px and up) widths.
- The app is installable to the home screen as a PWA, so every deploy reaches everyone at once with no store review.
- Limitation: background sync and push notifications are restricted on iPhones, so reminders go by email (SMS or WhatsApp later).

**Camera:**

- An in-app camera screen (browser camera API) with the back camera by default, live preview, photo capture and video recording. Video is capped at 60 seconds and 720p, about 20 MB per clip.
- **Fallback:** if the camera is blocked or unsupported, the app opens the phone's own camera through a file picker. That evidence is accepted and flagged.
- HTTPS is required, and is provided by Vercel. A short explanation appears before the permission prompt.

**Photography protocol** (set per program; shown on the camera screen with an example photo):

- The sample's QR label is visible in every frame, which ties the photo to the sample.
- A grey and colour reference card sits in frame, so colour is judged against a fixed reference rather than room light.
- Plain background, fixed angle and distance, and diffuse light without flash glare, as the protocol specifies.
- Where colour, viscosity or similar properties matter scientifically, the protocol requires a measurement from a suitable instrument. Photos support measurements; they don't replace them.

**Quality check** (live on the viewfinder, again after capture, and again on the server):

| Check | Measure | Starting rule (calibrated before the pilot) |
| --- | --- | --- |
| Too dark / too bright | Average brightness, 0–255 | Between 70 and 190 |
| Crushed shadows / blown highlights | Share of near-black / near-white pixels | Under 5% each |
| Blurry | Sharpness score (edge-detection variance) | Above a threshold set from sample photos |
| Too small | Resolution | Long edge 1,600 px or more |
| Label visible | QR code detected in the frame | Required when the protocol asks for it |

A failed check asks for a retake with a plain tip. A naturally very dark or white product can be submitted anyway with a reason, and is flagged.

**Originals are the scientific record:** the file is uploaded exactly as captured, at the best resolution the device provides, and is never modified. The worker creates derivatives: a 2,000 px display copy, a 400 px thumbnail, and a metadata-scrubbed copy for datasets. **Capture metadata** is recorded with every file: capture session ID, device and browser, client capture time, server receipt time, SHA-256 checksum and a perceptual hash. Location is off by default; a program can require it with the manufacturer's consent.

**AI-assisted review:** for each photo (and frames extracted from each video), Claude returns structured flags: label visible and matching, reference card present, visible changes (separation, colour shift, sediment, foam), and image problems. The model, model version and prompt version are stored with every result. **Claude flags; people decide.**

## Measurements and instrument data

Every measurement records where it came from: who, how, with which instrument, and whether that instrument was calibrated. Instrument and time-series files are accepted from the start, so a single typed number never has to stand in for a whole production process.

**Each measurement stores:** variable, target value (if any), actual value, unit as entered and converted value, source (manual entry, instrument file or photo-derived), method, equipment ID, the person who recorded it, recorded-at time (and server receipt time), and the sample or run it belongs to.

**Equipment register:** each manufacturer lists the instruments it uses for a program (for example a viscometer, pH meter, thermometer or mixer). Each entry has a model, serial number and calibration records (date, certificate file, due date). The protocol can require calibrated equipment for specific variables. A measurement taken with an instrument whose calibration has expired is accepted and flagged.

**Instrument and time-series files:**

1. The operator uploads a CSV or log export from a mixer, data logger or PLC alongside the run.
2. On first use per instrument, a designer maps its columns (time, value, unit) to protocol variables. The mapping is saved for next time.
3. The worker parses the file into timestamped readings linked to the run and variable, and keeps the original file unchanged.
4. Fieldbook summarises each series (min, max, mean, time outside tolerance) and flags excursions, such as a temperature spike, against the target.

Why this matters: an operator who types a final temperature of 60 °C hides a 5-minute spike to 85 °C that may be the reason the batch failed. The series captures it.

**Later, not now:** live sensor and PLC connections that stream readings directly. The data model already stores timestamped readings with their source, so adding live feeds won't require restructuring.

## Review, verification and anti-fraud

Data passes automated checks, then a data review, then expert verification where the program requires it. No single control proves authenticity. Fieldbook aims for **traceability, detection and accountability**, and audits start with the first real pilot.

**Stage 1: automated checks on submission.** Hard validation blocks only malformed or impossible values. Everything else becomes a flag with a risk weight:

- Value outside the expected range, or a deviation beyond tolerance
- Equipment calibration missing or expired
- Photo quality override, gallery upload instead of in-app capture, or typed sample ID instead of a scan
- QR label not detected, or belonging to a different sample
- Large gap between capture time and server receipt
- Exact duplicate (same checksum) or near-duplicate (perceptual hash) of evidence from another sample or run
- Identical or suspiciously regular value sets across runs (for example always round numbers)
- Late submission
- Instrument-series excursions
- Claude's image flags

**Stage 2: data review.** The data reviewer checks completeness, traceability, protocol adherence and evidence quality, and confirms the proposed outcome. Decisions: Verified, Needs correction (with field-level instructions) or Invalid (with reason). The queue is sorted by risk score.

**Stage 3: expert verification** (mandatory for real programs). A qualified expert judges scientific validity, confirms or changes the outcome, and writes annotations explaining why the outcome happened. Those annotations become the expert-annotated product.

**Expert annotations are graded, not treated as facts.** An expert's explanation may still be a hypothesis, so every annotation records its level of knowledge:

| Level | Meaning | Example |
| --- | --- | --- |
| Observed fact | Directly seen or measured, with linked evidence | The product separated on day 14 |
| Interpretation | The expert's reading of the evidence | The layer pattern indicates creaming |
| Hypothesis | A possible cause, not yet tested | Emulsifier concentration may have been too low |
| Supported causal conclusion | A cause isolated by controlled runs, which are linked | Runs C04–C06 isolate emulsifier concentration as the cause |

Each annotation also records confidence (low, medium or high), supporting evidence, alternative explanations, limitations, and the author's expert profile. Releases export the level, so a buyer training models can include or exclude hypotheses deliberately.

**Detection and audit controls:**

| Control | How it works |
| --- | --- |
| Sample label in frame | Ties each photo to one physical container |
| Capture sessions | Evidence from one session is grouped; server times can't be set by the device |
| Random evidence requests | The app asks for a live photo of a specific sample within a time limit, showing a one-time code displayed in the app |
| Retained-sample re-testing | A share of samples (for example 1 in 10 runs) is shipped to Datafield or an independent lab and re-measured |
| Risk-based audits | High-risk runs trigger a live video call or site visit; audits are included from the first pilot |
| Contract accountability | Falsified data means repayment and termination, stated in the agreement |

**Corrections and revision history (resolves REQ-11):**

- A recorded value is never overwritten. Every correction creates a new revision with the old value, new value, who changed it, when, and why.
- Correcting a verified record sends it back to Pending review. Any unpaid earning on it is voided until it's verified again.
- If the record was already paid, Fieldbook opens a reconciliation item instead of changing history (see Payments).
- Reviews lock the revision they judged. If two reviewers act at once, only the first decision is applied and the second is told the record changed (resolves QA-015).

## Agreements and contracts

Each assignment has its own agreement. The manufacturer's authorised signer must accept it before any run can start, and both sides can open every version at any time.

**Contents** (a template with fields filled from the assignment):

- Parties (the contracting Datafield entity is to be confirmed), program reference, start and end dates
- Runs assigned, rate per run, currency, and payment terms (see Payments): schedule, deposit, partial-data and early-close terms, payment timing after verification
- That pay depends on verified data, not on experiment outcome, and that verified safety aborts are paid
- Data ownership: Datafield owns the experiment data it pays for; the manufacturer's own recipes and customer information stay theirs. Permitted uses of the data are listed explicitly: AI training, evaluation, redistribution, publication and sublicensing, each allowed or not
- Confidentiality, and that the manufacturer is never named in any dataset without written consent
- Evidence and audit rights: random evidence requests, retained-sample shipping, live calls and site visits
- Consequences of falsified data: repayment and termination
- Disclosure that evidence is processed by an AI provider, and photo guidance to avoid people and unrelated products
- Safety: the operator's right and duty to stop at a safety stop condition
- Termination and dispute resolution

**Signing (clickwrap acceptance):**

1. An admin generates the agreement. The text is frozen as a version, with a SHA-256 fingerprint.
2. The company owner reads it, ticks "I agree", and types their full name and job title.
3. Fieldbook records who, when, IP address, device, version and fingerprint, and renders a signed PDF that both sides can download.
4. Runs stay locked until it's signed.

**Amendments (resolves QA-025):** an amendment is a new version. Each run's compensation terms are locked when the manufacturer commits to that run, before production starts. An amendment never changes a committed run's terms unless both parties explicitly agree for that run. New runs wait until the amendment is accepted. A pending amendment never blocks recording: operators can always log safety incidents, observations and time-sensitive measurements on runs already in progress. A pending amendment affects only commercial eligibility (earnings and release), never data capture (QA-061).

**Legal note:** electronic acceptance like this is widely recognised (for example under the US ESIGN Act and the Philippine E-Commerce Act). This spec isn't legal advice: a lawyer must review the template for each partner's country before real use. A formal e-signature service (DocuSign or Dropbox Sign) can replace clickwrap later without changing the data model.

## Manufacturer qualification

A manufacturer must be qualified for a specific program before any assignment can start. Two factories with "a mixer" can differ a lot in capacity, precision and conditions, so qualification checks capability against the program's actual requirements.

**Capability profile** (one per manufacturer, kept up to date):

- Manufacturing categories and sites
- Batch capacity range
- Equipment, with model, capacity and precision (linked to the equipment register and calibration records)
- In-house testing (e.g. pH, viscosity, stability chambers)
- Available storage conditions (temperature and humidity)
- Certifications (e.g. GMP, ISO 9001)
- Trained staff and a safety contact
- **Device and connectivity check:** the devices and operating systems in use, camera availability, Wi-Fi or mobile signal in production and storage areas, and whether photography is allowed in those areas (and where it can happen instead)

**Program eligibility checklist** (generated from the protocol):

| Requirement | Checked how |
| --- | --- |
| Required equipment available | Matched against the equipment register |
| Calibration records verified | Certificates uploaded and in date |
| Qualified personnel assigned and trained | Named operators acknowledged the guidelines |
| Required storage conditions available | Confirmed per sample group |
| Safety assessment completed | Safety contact signs off the program's hazards and stop conditions |
| Photography arrangement agreed | Allowed where needed, or an agreed alternative location |
| Device and connectivity check passed | Test capture and upload from the actual work areas |
| Agreement and data rights signed | Agreement accepted, including permitted uses |

**Hard blockers vs. conditional requirements:** the assignment stays locked until every requirement passes. Only conditional requirements can be overridden.

| Requirement | Category | Override |
| --- | --- | --- |
| Safety assessment completed | Hard blocker | **Never** |
| Agreement signed | Hard blocker | **Never** |
| Required data rights granted | Hard blocker | **Never** |
| Equipment suitable for the protocol | Hard blocker | **Never** |
| Qualified personnel for hazardous steps | Hard blocker | **Never** |
| Required storage conditions available | Hard blocker | **Never** |
| Optional certification missing | Conditional | Reason plus second approver |
| Alternative photography arrangement | Conditional | Reason plus second approver |
| Alternative measurement method | Conditional | Expert's scientific approval plus second approver |
| Device and connectivity gaps with a workable plan | Conditional | Reason plus second approver |

Hard blockers have no override path in the app, the API or the database. Fixing the underlying problem is the only way through. Two people approving an unsafe experiment don't make it safe (QA-051). Every conditional override is recorded as an escalation (QA-032, QA-052).

**Re-qualification:** if a calibration expires, equipment changes or key staff leave, the affected items reopen. New runs pause until they pass, and measurements taken with out-of-calibration equipment are flagged (QA-047).

**Performance history** (visible to Datafield only): verified-run rate, correction rate, late or missed observations, and audit results. Over time this becomes a record of which partners produce reliable data, a long-term advantage that competitors can't quickly copy.

## Guidelines and progress checklist

Every program shows its instructions and a checklist of everything required. Each item shows what's done, what's due and what's missing, for every sample, run, assignment and the program as a whole.

**Guidelines:**

- Each protocol version has its own guidelines: procedure, safety notes and stop conditions, the photography protocol with good and bad examples, labelling, storage, and what to do if something goes wrong. PDF attachments are allowed.
- Operators acknowledge the guidelines before their first task. A new version asks again before the next task.
- Guidance also appears in context: photo instructions on the camera screen, and help text and an example under each field.

**Checklist** (generated from the protocol and sampling plan, plus manual tasks the designer adds, such as "Ship retained sample S02 to Datafield" with proof upload):

| Level | Items |
| --- | --- |
| Assignment | Agreement signed · guidelines acknowledged · equipment registered and calibrated · all runs verified · payment released |
| Run | Production logged · deviations explained · instrument files attached · samples labelled and scanned · data review · expert verification (if required) |
| Sample | Each observation (day 0, 7, 14, 30…) · storage confirmed · chain-of-custody events (if shipped) |

Each item shows one status: Done · Due today · Upcoming · Overdue · Needs correction · Missed · Not applicable. Progress bars appear at each level, and Datafield sees the same view across all manufacturers.

## Payments

Payment terms are set per agreement, and the default is one payment at completion. The ledger also supports per-run payments, milestones and deposits, so one disputed run never has to block a whole program unless the agreement says so. Fieldbook tracks money; it never moves it.

**Payment terms an agreement can use:**

| Term | How it works | Default |
| --- | --- | --- |
| At completion | One payment when every run is verified, incomplete or closed | Yes |
| Per verified run | Each run becomes payable once its data is verified | Off |
| Milestones | Set percentages at defined points (e.g. production verified, final observation verified) | Off |
| Deposit | A percentage paid up front, offset against later payments | 0% |
| Partial-data terms | What an Incomplete run earns, e.g. pro rata by verified observations | Pro rata |
| Early close | Settlement if the program ends early: verified runs at full rate, incomplete runs per partial terms, minus deposit | Included |
| Safety aborts | Verified safety-aborted runs earn the full rate | Full rate |

**Ledger states** (resolves REQ-06): each amount moves through earned → payable → approved → released → confirmed.

- **Earned:** the run's data is verified, so the work has value.
- **Payable:** the agreement's terms say it's now due (immediately for per-run terms, at the end for completion terms).
- **Approved:** a payment approver has approved it.
- **Released:** paid outside Fieldbook; finance has uploaded proof of transfer and recorded the reference.
- **Confirmed:** the manufacturer has confirmed receipt in the app.

**Controls:**

- **Separation of duties:** whoever reviewed a run's data can't approve its payment. Payments above a threshold set by the admin need a second approver.
- **Idempotency:** each payment action carries a unique key, so a double click or retry can never create a second payment (QA-016).
- **No edits to history:** corrections are void entries plus new entries.
- **Reconciliation** (QA-017): if paid data is later found invalid, Fieldbook opens a reconciliation item that is either offset against future payments or turned into a repayment request, as the agreement allows.
- **Disputes:** a company owner can dispute a rejection. The run is marked Disputed and a second reviewer decides.
- **Ceiling:** total earnings can't exceed the contract value. This is enforced in the database.
- **Currency** is set per agreement. Tax handling stays with finance, outside Fieldbook.

**Financial edge cases** (required behaviour):

- **Currency and precision:** one currency per agreement. Amounts are stored as integers in the currency's smallest unit, respecting its decimal places (USD 2, JPY 0). Fieldbook never converts currencies.
- **Rounding:** pro-rata and percentage amounts are calculated exactly and rounded once, half-to-even, at the final payable amount. The rounding rule is versioned with the agreement.
- **Rates are locked per run:** when the manufacturer commits to a run, its rate and payment terms are locked to the agreement version in force at that moment. Amendments apply only to runs committed afterwards. Changing a committed run's terms needs a run-level amendment that both parties accept, and it's recorded (QA-041, QA-054).
- **Deposit larger than final earnings:** for example a $20,000 deposit with $15,000 verified. Fieldbook records a $5,000 balance owed by the manufacturer and follows the agreement: offset against future work, or a repayment request (QA-040).
- **Over- and underpayment:** if a confirmed amount differs from the approved one, a variance item is opened and must be resolved.
- **Reversals:** a bounced or reversed transfer gets a reversal entry, and the amount returns to Approved.
- **Disputed confirmation:** if a manufacturer says money wasn't received, the payment is marked Disputed until finance resolves it.
- **Duplicate bank references:** the same external reference on two payments is blocked, unless it's explicitly marked as one transfer split across payments.
- **Concurrency:** approvals, releases and reconciliations on one assignment are processed one at a time, so two simultaneous actions can't both apply.
- **Permission:** only payment approvers can approve, and only finance can mark a payment released. Both are enforced on the server and API as well as the screen (QA-045, QA-066).

**Synthetic programs never touch real money.** Synthetic demos and internal tests can show simulated earnings to demonstrate the workflow, but the separation is enforced by the server and database, not just by labels:

- Simulated earnings are written to a separate simulation ledger. They never create real ledger entries, payable amounts, payments, reconciliations or balances owed (QA-053).
- Payment actions don't exist for synthetic programs: the API refuses them, and database constraints reject any real ledger row linked to a synthetic program.
- Production financial reports, manufacturer earnings totals and business metrics exclude synthetic records by default and can't be configured to include them (QA-059).
- **Environments:** demos run in a separate demo Supabase project with its own keys, holding only synthetic data. Staging and production are separate projects too, and none of them share credentials.

**Notifications and payment workflow (approved change, Dec 10, option A):** Slack keeps the team informed; every decision is made inside Fieldbook.

1. **Submission:** when a manufacturer submits work (production log, observation, incident or correction), a message goes to **#fieldbook-review**. It includes the manufacturer code, program code, run or sample ID, what was submitted, the number of flags, and a link. There is one Slack thread per run, later events reply in it, and an optional daily digest.
2. **Data review:** a reviewer follows the link (login and role required), reviews in Fieldbook, and decides Verified, Needs correction or Invalid. The decision is posted to the thread.
3. **Money due:** when an amount becomes payable under the agreement's terms (for completion terms, once for the whole program), a message goes to **#fieldbook-payments** with the manufacturer code, the amount, the terms and a link.
4. **Payment approval:** a payment approver, who is not the run's reviewer, approves in Fieldbook with MFA, plus a second approver above the threshold. Finance is then notified in Slack and by email.
5. **Invoice (if the agreement requires one):** the manufacturer is asked to upload their invoice, and approval waits until it arrives (QA-069).
6. **Payment sent:** finance pays outside the app, then uploads proof of transfer (receipt or bank confirmation) and enters the reference. Only then is the payment Released (QA-066).
7. **Manufacturer notified:** by email and in-app. They confirm receipt (Confirmed) or open a dispute (QA-067).

**Rules:**

- Slack messages never contain photos, measurements, research objectives, rates of other companies or personal data. They carry codes and a link that requires login (QA-063).
- Nothing can be approved from Slack: there is no approval endpoint reachable from it (QA-065).
- Notifications are background jobs: idempotent, retried, never posted twice. A Slack outage never blocks work in Fieldbook (QA-064).
- Synthetic programs post only to **#fieldbook-demo** (QA-068).
- Channel names and the finance mention group are configurable.

## Dataset Studio

Dataset Studio turns verified records into a buyer-ready release: selected by explicit rules, anonymised, checked, versioned and checksummed. It produces the package described in "What we sell."

**Building a release:**

1. **Choose the scope:** program, protocol versions, manufacturers, date range.
2. **Set the inclusion policy:** Verified runs are always included, whatever their outcome. Failed, inconclusive and safety-aborted runs are included by default. Incomplete runs are included only if the release's partial-data policy allows it, and are labelled partial. Invalid runs are never included and are listed in the quality report with their reason (resolves REQ-03 and QA-020).
3. **Choose what goes in:** outcome dataset, evaluation set (model predictions vs. outcomes), expert annotations, evidence files, instrument series.
4. **Anonymise:** manufacturers become stable codes (MFR-001), operator names are removed, and location and device metadata are stripped from evidence copies. Fieldbook scans for remaining identifiers and blocks the release until they're resolved (QA-019).
5. **Build:** the worker generates the files, the data dictionary (every field with definition, unit, method and allowed values), the quality report and the manifest with checksums.
6. **Check:** automatic checks confirm every file is in the manifest, checksums match, units are consistent across protocol versions (QA-018), and there are no orphan samples or runs. A designer reviews a preview.
7. **Release:** the release gets a version (1.0, 1.1…), is locked, and is recorded with the buyer, license and delivery date. Later corrections produce a new version with a change log and never alter a delivered release.

**Delivery:** a time-limited, logged download link, or transfer to the buyer's storage. Buyers never log in to Fieldbook.

**Evaluation scoring:** where model predictions exist, the release includes a simple score file (prediction vs. verified outcome per condition), so a lab can measure model accuracy immediately.

**Before any commercial release, three sign-offs are mandatory:**

1. **Program type check:** data from drafts, synthetic demos and internal tests can never enter a commercial release.
2. **Scientific sign-off:** a qualified expert signs the release, noting any limitations, and the sign-off appears in the quality report.
3. **Data rights review:** a qualified legal reviewer checks the contents for proprietary formulations, supplier-specific details, confidential production methods, equipment configurations, third-party intellectual property, and personal or customer information. Removing a manufacturer's name isn't enough on its own. The reviewer can require fields to be redacted or replaced with codes. Each release declares its intended uses (AI training, evaluation, redistribution, publication, sublicensing). The release is blocked for any use the underlying agreements don't permit (QA-037), and instrument attachments are checked too (QA-049).

**Training vs. held-out evaluation data (grouped splits):** splits are made by whole groups, never by individual records. Otherwise a model could see day 0 and day 7 of a sample in training and be "tested" on day 14 of the same sample. The expert sets the grouping level for each program from the research objective: sample, batch (run), formulation, manufacturer or whole program. Every record in a group lands on the same side.

- Each group is assigned to exploratory/training or held-out evaluation, and the assignment is locked before any release uses it.
- Fieldbook blocks any release, and any split change, that would put records from the same group on both sides (QA-057, QA-058).
- A training release can't include held-out groups. It's blocked, or allowed only with a recorded policy exception (QA-039). If held-out data is ever released for training under an exception, that evaluation set is permanently marked compromised for that buyer and use. It can never again be presented as clean evaluation data for them (QA-060).

**Release lifecycle:**

| State | Meaning |
| --- | --- |
| Draft | Being built and checked |
| Released | Locked and delivered; recipients, delivery dates, license, manifest and exact source revisions recorded |
| Superseded | A newer version replaces it; recipients are told |
| Withdrawn | No longer offered to new buyers; existing licenses continue |
| Recalled | Buyers are asked to stop using it, under their license terms |

**Correction and recall:** when a record is invalidated or corrected (for example a manufacturer is found to have fabricated measurements), Fieldbook automatically lists every release that contains it and every buyer who received it (QA-035). A correction case is opened: assess the impact, decide supersede, withdraw or recall, build the corrected version, notify buyers as their license requires, and record each buyer's acknowledgement. Fixing the internal database alone is never treated as enough.

**Deterministic, reproducible builds:** rebuilding a release later must produce exactly the same files and checksums as the original manifest (QA-036). Pinning the source records isn't enough on its own, so every release also pins and records:

- the source revision of every record;
- the export generator version. The release is rebuilt with that same version, and a newer generator always produces a new release version (QA-055). Each generator version stays runnable, not just recorded: it's packaged as a container image with locked dependencies, and CI re-runs a reference rebuild after every dependency upgrade (QA-062);
- the redaction and anonymisation rules version, and the manufacturer code mapping;
- file and row ordering (stable sort keys);
- serialisation settings (CSV dialect, encoding, line endings, JSON key order);
- numeric precision and rounding;
- timestamp format and time zone (UTC, ISO 8601).

No build time or other run-specific value is written into the data files. The build time is stored only in the release record (QA-056).

## Storage and retention

Supabase Storage is the source of truth for all files, and Google Drive holds an automatic browsable copy (option C, decided Dec 4). Originals are moved out of Supabase only after the Drive copy is proven, and only where the retention policy allows it.

**Where things live:**

| What | Where | Notes |
| --- | --- | --- |
| Records (text, numbers, statuses) | Supabase Postgres | A file is just a path and metadata here, so files never slow queries |
| Original evidence and instrument files | Supabase Storage, private bucket | Never modified; SHA-256 stored |
| Derivatives (display, thumbnail, scrubbed) | Supabase Storage, separate bucket | Regenerable from originals |
| Browsable copy | Google Drive Shared Drive "Fieldbook" | One folder per company → program → run → sample |
| Dataset releases | Supabase Storage, releases bucket | Locked once released |

**Uploads go straight from the device to storage**, with resumable uploads for weak signal, because Vercel functions reject request bodies over 4.5 MB ([Vercel docs](https://vercel.com/docs/concepts/solutions/file-storage)).

**Performance:** lists load 400 px thumbnails only; full images load on tap; lists are paged and images load as you scroll; files are served through Supabase's CDN.

**Google Drive copy:** a background job copies each original into the right folder, then confirms the Drive file's size and checksum. The app tracks Drive files by ID, so renaming folders in Drive breaks nothing. Service accounts have no storage quota of their own, so files must go into a Shared Drive ([Google Drive API](https://developers.google.com/workspace/drive/api/guides/about-shareddrives)). Membership of the Shared Drive is restricted to named Datafield staff and reviewed quarterly. Drive is a convenience copy, not the record: someone with access could edit or delete it.

**Archiving originals out of Supabase** happens only when all of these are true (QA-022):

1. The program is closed and its releases are delivered.
2. The retention period in the policy has passed (default: never archive; the admin sets it per program).
3. The Drive copy exists and its size and checksum match.
4. A restore test has fetched the file back and verified its checksum.
5. The deletion is logged.

If any check fails, nothing is deleted and the failure is reported. Thumbnails always stay in Supabase.

**Expected volume:** about 5 GB per program of 50 runs × 4 observations, including one short video per observation. Supabase Pro includes 100 GB, then charges about $0.021 per GB per month ([Supabase pricing](https://supabase.com/pricing)).

## Architecture and background jobs

A Next.js app on Vercel handles everything people do. Supabase holds the data, files and job queue. A separate long-running worker does the heavy work that serverless functions can't do reliably: media processing, video frames, instrument parsing, Drive copies and dataset builds.

```
Manufacturer operator (phone/tablet: runs, samples, observations, evidence)
Datafield staff (desktop: design, review, pay, release)
        |
        v
Fieldbook web app (Next.js on Vercel): pages + Server Actions, one shared validation module
        |
        v
Supabase: Auth (invite-only, MFA) | Postgres + RLS (orgs see own rows) | Storage (private originals) | Job queue (idempotent, retried)
   |                                         |
   v                                         v
Dataset Studio (versioned releases)      Worker service (long jobs, off Vercel)
   -> AI lab buyer (gets a release link)     -> Claude API (evidence flags only)
                                             -> Google Drive (verified copy; folders per company/program/run/sample)
```

Phones and desktops talk only to the app. The database enforces who sees what, and the worker service runs the long jobs (evidence processing, Claude reviews, Drive copies, dataset builds), so nobody waits on them.

| Component | Choice | Why |
| --- | --- | --- |
| Web app | Next.js (App Router), TypeScript strict, Tailwind, shadcn/ui; installable PWA | Familiar stack; one codebase for phone, tablet and desktop |
| Writes | Server Actions and route handlers, validated with Zod | The same rules run in the browser for instant feedback and on the server, where they can't be bypassed |
| Database | Supabase Postgres with row-level security | Company isolation is enforced by the database itself |
| Auth | Supabase Auth: invite-only, magic link, MFA for admins and payment approvers | No passwords to reset; strong auth where money and data are controlled |
| Files | Supabase Storage, private buckets, direct resumable uploads | Avoids the 4.5 MB function limit and keeps files private |
| Job queue | A Postgres-backed queue in Supabase | Jobs survive crashes and retries are safe |
| Worker | A small Node.js service in a container (ffmpeg, image tools), hosted outside Vercel; host to be chosen | No serverless time limits for video, exports and Drive sync |
| AI | Claude API (vision) for evidence flags | Advisory only; model and prompt versions logged |
| Drive | Google Drive API via a service account on the Shared Drive | Browsable copy for the team |
| Email | Transactional email provider for invites, reminders and manufacturer notices (to choose); a Slack app (bot) posts team notifications to #fieldbook-review, #fieldbook-payments and #fieldbook-demo through worker jobs | Delivery and bounce tracking |
| Monitoring | Sentry for errors; Supabase and worker logs | Errors are seen before users report them |
| CI | GitHub Actions; Vercel preview deployments | Every change is tested and previewed |

**Every background job has:**

- an **idempotency key**, so running it twice has the same effect as once;
- a **retry policy** with backoff and a **maximum number of attempts**;
- a **timeout** per job type;
- a **dead-letter** state after the last attempt, with the error saved;
- a **manual retry** button in the admin view, plus a list of stuck and failed jobs.

**Job types:** evidence derivatives and hashes · Claude evidence review · video frame extraction · instrument file parsing · Drive copy and verification · archive restore test · reminder emails · Slack notifications · dataset build and checks. Short jobs may run in Supabase Edge Functions; anything that can run long goes to the worker. Tenkara Inbox's email sync showed what happens when long work runs inside serverless time limits.

**Design rules:**

- The protocol is data, not code.
- One validation module, shared by browser and server.
- An append-only audit log for every state change.
- Money in integer cents with a currency code.
- Times stored in UTC and shown in each organisation's time zone.
- All interface text externalised for translation.

## Data model

The schema follows the glossary exactly: program → protocol version → design condition → assignment → run → sample → observation → measurement and evidence → review → earning → dataset release. It's written as migration files and reviewed before any screen is built.

| Area | Tables | Key points |
| --- | --- | --- |
| Identity | organizations, profiles, memberships, membership\_roles, invites | A person has many memberships, and each membership has many roles (resolves REQ-05). Membership status is checked on every request |
| Program | programs, program\_confidential, model\_predictions, protocol\_versions, variables, design\_conditions, sample\_groups, observation\_templates, guidelines, guideline\_acks, templates | Confidential objective and predictions live in a separate table that manufacturers can never read (QA-002). Variables carry role, unit, method, tolerance, expected range and hard limits |
| Contract | assignments, agreements, agreement\_acceptances | Payment terms are stored as structured data on each agreement version |
| Work | runs, samples, custody\_events, observations, measurements, measurement\_series, readings, equipment, calibrations, deviations, incidents | A run stores outcome, quality status and expert status separately. Measurements store target and actual. Samples can have parent samples (sub-samples) |
| Evidence | evidence, evidence\_derivatives, capture\_sessions, ai\_reviews | Evidence attaches to a run, a sample, an observation or an incident, so production media doesn't need a check-in (resolves REQ-10). Originals have checksum and perceptual hash; Drive ID and verification time are stored |
| Review | reviews, flags, expert\_annotations, revisions, disputes, evidence\_requests, audits | Every review names the revision it judged. Revisions hold old value, new value, actor and reason |
| Money | ledger\_entries, payments, reconciliations | Ledger entries are append-only, with a unique idempotency key. Payments record approver, second approver and release reference |
| Data products | dataset\_releases, release\_items | Every included or excluded run is listed with the reason. Manifest checksum is stored |
| System | jobs, checklist\_items, notifications, audit\_log | Jobs have a unique idempotency key, attempts, timeout and dead-letter state. The audit log is append-only |

**Added in v3.1:**

| Area | Tables and fields | Key points |
| --- | --- | --- |
| Manufacturers | manufacturer\_profiles, capabilities, site\_assessments, program\_qualifications, qualification\_items | An assignment can't start until its qualification has passed or has a recorded escalation |
| Expert | expert\_profiles, expert\_approvals, release\_signoffs | Approvals point to an exact protocol version and record scope and limitations |
| Program | programs.program\_type, design\_warnings | Synthetic and internal program types are excluded from commercial releases by constraint |
| Model | model\_predictions gains provider, model\_id, system\_instructions, context, tools, config, confidence, rubric\_version, locked\_at, sha256 | Locked predictions can't be updated |
| Observations | observations.kind (scheduled / unscheduled), actual\_day\_offset | An unscheduled observation never takes a scheduled slot |
| Annotations | expert\_annotations gains level, confidence, evidence links, alternatives, limitations | The level is exported with every annotation |
| Data rights | data\_rights\_reviews, agreements.permitted\_uses | A release needs an approved review covering each declared use |
| Releases | release\_recipients, release\_events, release\_source\_revisions, record\_splits, correction\_cases | Invalidating a record finds every release and recipient affected |
| Money | ledger\_entries gains reversal and variance kinds; earnings.rate\_version; payments.external\_ref unique unless marked split | Terms locked at run commitment (runs.committed\_at, runs.terms\_version); duplicate references blocked |
| Devices | device\_queue\_reports | Supervisors see devices holding unsent work |

**Added Dec 10 (Slack payment workflow):** `payments` gains `invoice_file_id`, `proof_file_id`, `released_by` and `released_at`. A `slack_threads` table maps a run or payment to its channel and thread. `notifications` records every Slack, email and in-app notice with its idempotency key and delivery status. Membership roles gain `finance`.

**Database-level guarantees** (enforced by constraints, not just screens):

- One review decision per record revision
- One sample code per physical sample, never reused
- Earnings can't exceed the assignment's contract value
- No duplicate ledger entry or payment for the same idempotency key
- Published protocol versions and released datasets can't be updated
- Every measurement references a variable from the run's own protocol version

## Security and privacy

The main risks are: a manufacturer seeing another manufacturer's data or our confidential research goals, evidence or datasets leaking, someone tampering with payments, and personal information reaching a buyer. Each has a specific control and an automated test.

| Threat | Control | Test |
| --- | --- | --- |
| Manufacturer reads another company's run by URL or API | Row-level security on every table, keyed to active memberships | QA-001 |
| Manufacturer reads confidential fields | Confidential data in separate tables with no manufacturer access; row-level security protects rows, not columns, so no secret sits beside public fields | QA-002 |
| Disabled user keeps an open session | Every request checks the account and membership are active; sessions revoked on disable | QA-003 |
| Privileged server code bypasses row-level security | The service key is used only in the worker and a few server routes, each with explicit authorisation checks and its own tests | Unit tests per route |
| Payment tampering or self-approval | Separation of duties, second approver above a threshold, MFA, append-only ledger, audit log | QA-015, QA-016 |
| Shared or guessed file links | Private buckets, random paths, short-lived signed links issued only after an access check | Access tests |
| Google Drive exposure | Shared Drive membership restricted to named staff, access reviewed quarterly, no public links | Manual review |
| Drafts left on a shared device | Drafts keyed to the user, cleared on logout, expire after 14 days | E2E test |
| Personal data in buyer datasets | Anonymisation step; release blocked until no identifiers remain | QA-019 |
| Factory photos sent to an AI provider | Disclosed and agreed in the contract; photo guidance avoids people; Claude API inputs aren't used for training by default | Contract review |
| Leaked secrets | Secrets only in server and worker environment variables, never in the browser; rotated on exposure; secret scanning in CI | CI check |

**Data ownership:** Datafield owns the experiment data it pays for, under each agreement. Manufacturers keep their own recipes and customer information. Datasets never name a manufacturer without written consent.

**Slack:** messages carry codes and links only, never evidence, measurements, confidential objectives, rates or personal data. Every link requires a Fieldbook login and the right role. The Slack bot token lives only in the worker's environment and can post messages but not read channels. Approvals can't be made from Slack.

## Edge cases

This is the single list of situations most likely to break the app or corrupt the data, with the agreed handling for each. All are in scope.

| ID | Area | Situation | Handling |
| --- | --- | --- | --- |
| EC-01 | Capture | Signal drops mid-form | Draft autosaves every few seconds and restores on reopen |
| EC-02 | Capture | Double tap or network retry on submit | Unique request ID; the server ignores duplicates |
| EC-03 | Capture | Value entered in the wrong unit | Unit always shown; allowed alternatives converted; the rest flagged by range check |
| EC-04 | Capture | Real value outside the expected range | Accepted with a note and flagged; never blocked |
| EC-05 | Capture | Impossible value (negative mass, % over 100) | Blocked with a plain message |
| EC-06 | Capture | Actual condition differs from target | Both stored; deviation recorded with explanation; run kept as off-design |
| EC-07 | Capture | Batch was run yesterday, logged today | Real production time entered (up to 3 days back, flagged); observations computed from it |
| EC-08 | Samples | Scanned sample belongs to another run or isn't due | Mismatch shown before anything is recorded |
| EC-09 | Samples | Label damaged or unreadable | Supervisor reprints (logged); typed ID allowed but flagged |
| EC-10 | Samples | One batch split into containers under different storage | Each sample has its own ID and observation history |
| EC-11 | Samples | Sample lost, broken or used up | Status recorded with reason; remaining observations marked Not applicable |
| EC-12 | Evidence | Camera blocked or unsupported | File-picker fallback, flagged; no silent loss |
| EC-13 | Evidence | Photo too dark, bright or blurry | Retake with a tip; override with reason for genuinely dark or white products |
| EC-14 | Evidence | Upload interrupted | Kept on device in the upload queue; resumes; user warned before leaving |
| EC-15 | Evidence | iPhone HEIC format | Converted for display; original kept unchanged |
| EC-16 | Evidence | Same or near-identical photo reused | Checksum and perceptual-hash match flagged |
| EC-17 | Evidence | Claude unavailable or wrong | Evidence saved; review job retried; humans review without it; overrides logged |
| EC-18 | Evidence | Video too long or large | Recording stops at 60 seconds, 720p |
| EC-19 | Schedule | Observation due on a weekend or holiday | Window covers it; supervisor or admin can extend one observation with a note |
| EC-20 | Schedule | Observation submitted late | Accepted until the late limit and flagged; counts once verified |
| EC-21 | Schedule | Observation missed entirely | Marked Missed; later observations stay valid; run becomes Incomplete unless optional |
| EC-22 | Schedule | Time zones and daylight saving | Due dates computed in the manufacturer's zone, stored in UTC; tested across a DST change |
| EC-23 | Outcome | Product fails during production or observation | Outcome Failed; fully eligible for verification, pay and export |
| EC-24 | Outcome | Safety stop reached | Operator stops and files an incident; Aborted for safety; paid if verified |
| EC-25 | Protocol | Design must change mid-program | New version for new runs; existing runs keep theirs; releases label versions |
| EC-26 | Protocol | Formulation rows don't total 100% | Blocked, showing the current total |
| EC-27 | People | Operator leaves mid-run | Disabled at once; supervisor reassigns tasks; history keeps who did what |
| EC-28 | People | Two people edit the same record | Second save refused with "this changed"; no silent overwrite |
| EC-29 | People | Invite expired, used or forwarded | "Ask for a new invite"; invites are bound to one email |
| EC-30 | People | Invited email already belongs to another organisation | New membership created only by an admin decision |
| EC-31 | Review | Two reviewers decide at once | First decision applies; second told the record changed |
| EC-32 | Review | Verified record is corrected | New revision; back to Pending review; unpaid earning voided until re-verified |
| EC-33 | Review | Manufacturer disagrees with a rejection | Dispute opened; a second reviewer decides |
| EC-34 | Money | Paid data later found invalid | Reconciliation item: offset or repayment request per agreement |
| EC-35 | Money | Admin double-clicks release | Idempotency key: one payment only |
| EC-36 | Money | Program can't be finished | Early-close settlement per the agreement's terms |
| EC-37 | Agreement | Amended during an active program | Submitted work stays under its version; new runs wait for acceptance; due observations never blocked |
| EC-38 | Agreement | Signer leaves the company | Acceptance stays valid; new owner invited |
| EC-39 | Storage | Drive copy fails | Original safe in Supabase; job retries; sync status shown |
| EC-40 | Storage | File renamed or moved in Drive | Tracked by Drive file ID |
| EC-41 | Storage | Archive restore test fails | Nothing deleted; failure reported |
| EC-42 | Export | Release mixes protocol versions | Version recorded per run; units normalised and checked |
| EC-43 | Export | Identifying metadata left in evidence | Release blocked until removed |
| EC-44 | Export | Error found after delivery | New release version with change log; the delivered one is never altered |

**Added in v3.1:**

| ID | Area | Situation | Handling |
| --- | --- | --- | --- |
| EC-45 | Schedule | Sample checked after the late limit | Recorded as an unscheduled observation; the missed one stays missed |
| EC-46 | Qualification | Calibration expires or key staff leave mid-program | Items reopen; new runs pause; affected measurements flagged |
| EC-47 | Qualification | Photography not allowed in the production area | Agreed alternative location recorded at qualification |
| EC-48 | Design | Every condition runs at a different single site | Confounding warning; balanced allocation suggested; expert decides |
| EC-49 | Evaluation | Prediction entered after outcomes are known | Can't score runs already started |
| EC-50 | Evaluation | Held-out records selected for a training release | Blocked, or allowed only with a recorded policy exception |
| EC-51 | Release | Fabricated data found in a delivered release | Affected releases and buyers listed; correction case; supersede, withdraw or recall |
| EC-52 | Release | Agreement doesn't permit AI training use | Release blocked for that use |
| EC-53 | Release | Supplier names or formulation details in the data | Data rights review requires redaction or codes before release |
| EC-54 | Money | Deposit exceeds verified earnings | Balance owed recorded; offset or repayment per agreement |
| EC-55 | Money | Rate amended mid-program | Completed runs keep their original rate |
| EC-56 | Money | Same bank reference entered twice | Blocked unless marked as a split transfer |
| EC-57 | Device | Shared tablet signed out with unsent work | Warning; work stays queued for that user only and is hidden from others |
| EC-58 | Jobs | Worker crashes after doing a job but before recording it | Idempotency key stops the retry repeating side effects |

**Added Dec 10 (Slack payment workflow):**

| ID | Area | Situation | Handling |
| --- | --- | --- | --- |
| EC-59 | Notifications | Slack unavailable or rate-limited | Jobs retry with backoff; work in Fieldbook is unaffected; no duplicate posts |
| EC-60 | Notifications | Busy program floods the review channel | One thread per run; updates as replies; optional daily digest |
| EC-61 | Notifications | Someone without access opens a Slack link | Login required; access denied without the right role and organisation |
| EC-62 | Payments | Finance uploads the wrong proof of transfer | The upload is voided with a reason and a new one attached; both kept in history |
| EC-63 | Payments | Required manufacturer invoice missing | Approval waits; the manufacturer is reminded by email |

## Testing and QA

Every change goes through a pull request and merges only when automated checks pass, including negative and security cases, not just the happy path. Named release gates must pass before a demo and before any real manufacturer touches the app.

**Pull-request workflow:**

1. One feature or fix per branch.
2. PR template: what and why, linked spec section, screenshots on phone and desktop, tests added, migration notes, and a checklist.
3. GitHub Actions: type check, lint, unit tests (Vitest), database tests (access rules, constraints), Playwright end-to-end, secret scanning.
4. A Vercel preview for hands-on checking.
5. The main branch is protected: no direct pushes; merging needs green checks plus a review when a second person is available.
6. House rule: no feature merges without its tests, and every bug fix adds a test that would have caught it.

**Environments:** each CI run starts a local Supabase with seeded data (isolated, reset every run). A staging Supabase project and Vercel preview are used for manual testing. Production is separate, with no test data.

**Playwright device matrix:**

| Project | Device | Engine | Covers |
| --- | --- | --- | --- |
| Desktop | 1280 × 800 | Chromium | Designer, reviewer, admin, payments, Dataset Studio |
| Android phone | Pixel 7 | Chromium | Operator flows; fake camera from prepared clips (good, dark, bright, blurry, label visible) |
| iPhone | iPhone 14 | WebKit | Operator flows; file-picker fallback (WebKit can't fake a camera) |
| Tablet | iPad | WebKit | Layout, supervisor and operator flows |

Real iPhone, Android and iPad devices are tested by hand at each milestone.

**Acceptance tests** (QA-001 to QA-025 from the independent review; QA-026 to QA-030 added):

| ID | Scenario | Expected |
| --- | --- | --- |
| QA-001 | Manufacturer A opens Manufacturer B's run by URL | Access denied |
| QA-002 | Operator requests confidential program fields via the API | Not returned |
| QA-003 | Disabled operator submits with an open session | Denied |
| QA-004 | Designer edits a published protocol | New version; existing runs keep theirs |
| QA-005 | Failed experiment with complete evidence | Verifiable, payable, exportable |
| QA-006 | Actual condition differs from target | Actual kept; deviation flagged |
| QA-007 | Out-of-range observation | Preserved with note and review |
| QA-008 | Operator scans another run's sample | Mismatch caught before submission |
| QA-009 | One batch split into several samples | Each keeps its own history |
| QA-010 | Same photo on two runs | Duplicate flagged |
| QA-011 | Connection drops during upload | Upload recovers; nothing lost |
| QA-012 | AI provider down | Evidence kept; human review works |
| QA-013 | Observation window crosses DST or time zone | Correct window |
| QA-014 | One observation missed | Recorded as missed; later ones valid |
| QA-015 | Two reviewers approve at once | One approval, one earning |
| QA-016 | Double-click on payment release | One payment |
| QA-017 | Paid data later invalidated | Auditable reconciliation |
| QA-018 | Release spans protocol versions | Versions and units correct |
| QA-019 | Evidence still carries identifying metadata | Release blocked |
| QA-020 | Incomplete run with useful observations | Exportable under the partial-data policy |
| QA-021 | Drive copy fails | Original preserved |
| QA-022 | Archive restore fails | Deletion prevented and reported |
| QA-023 | Camera permission denied on iPhone | Usable fallback |
| QA-024 | Approved measurement corrected | Old, new, actor and reason traceable |
| QA-025 | Agreement amended mid-program | Correct versions and continuation rules |
| QA-026 | Safety stop reached | Aborted for safety; verified incident earns the full rate |
| QA-027 | Deposit agreed, program completes | Deposit offset correctly in the final payment |
| QA-028 | Instrument file shows a temperature spike | Excursion flagged against the target |
| QA-029 | Random evidence request expires unanswered | Run flagged for audit |
| QA-030 | Operator without earnings visibility | Contract values hidden |

**Added in v3.1** (QA-031 to QA-050, from the second independent review; 50 acceptance tests in total, on top of unit, integration and regression tests):

| ID | Scenario | Expected |
| --- | --- | --- |
| QA-031 | Publish a real program without expert approval | Publishing blocked |
| QA-032 | Assign a program to an unqualified manufacturer | Blocked, or escalated with a second approver |
| QA-033 | Design where site and treatment are fully confounded | Warning shown; acknowledgement required |
| QA-034 | Observation submitted after the late limit | Kept as unscheduled; the missed observation unchanged |
| QA-035 | Invalidate a record that's in a delivered release | Affected releases and buyers identified; correction case opened |
| QA-036 | Rebuild a release from its pinned source revisions | Files and checksums match the original manifest |
| QA-037 | Release declared for AI training without that right | Blocked for that use |
| QA-038 | Edit a locked model prediction after outcomes are recorded | Blocked; any new prediction is a separate record |
| QA-039 | Held-out evaluation records in a training release | Blocked, or allowed only with a recorded exception |
| QA-040 | Deposit exceeds final verified earnings | Correct balance owed generated |
| QA-041 | Agreement rate changes after a run was produced | Original rate kept for that run |
| QA-042 | Connection lost during submission | Data kept; status shows "Saved on this device," not "Received" |
| QA-043 | Operator signs out of a shared device with drafts | Next user can't see or submit them |
| QA-044 | Manufacturer requests another company's evidence by storage path | Access denied |
| QA-045 | Non-approver calls payment approval through the API | Denied |
| QA-046 | Worker crashes after a job's side effects, before acknowledging | Retry doesn't repeat side effects |
| QA-047 | Calibration expires during an active program | Affected measurements flagged; new runs paused |
| QA-048 | Sample destroyed during measurement | Later observations Not applicable, with reason |
| QA-049 | Confidential identifier inside an instrument attachment | Disclosure prevented; release blocked |
| QA-050 | Admin tries to delete approved audit history | Blocked |

**Added in v3.2** (QA-051 to QA-059, negative tests for the third review's clarifications; 59 acceptance tests in total):

| ID | Scenario | Expected |
| --- | --- | --- |
| QA-051 | Two admins try to override a hard blocker (safety, agreement, data rights, equipment, hazardous-work personnel, storage) | No override path in the UI, API or database; assignment stays locked |
| QA-052 | Conditional requirement overridden | Allowed only with reason and second approver; recorded as an escalation |
| QA-053 | Synthetic program run verified and "earned" | Only a simulation-ledger entry; no real ledger entry, payable or payment; payment API refuses |
| QA-054 | Rate amended after a run is committed, before submission | The run keeps its locked terms unless a run-level amendment is accepted by both parties |
| QA-055 | Release rebuilt after the export generator is upgraded | Rebuilt with the pinned generator version; identical checksums; a newer generator means a new release version |
| QA-056 | Same release built twice at different times | Byte-identical files; no build time inside data files |
| QA-057 | Records from one sample or batch assigned to both training and held-out | Blocked by the grouped-split rule |
| QA-058 | Grouping set at manufacturer level; one manufacturer's runs on both sides | Blocked |
| QA-059 | Production financial report or metrics run where synthetic records exist | Synthetic records excluded, and can't be included by configuration |

**Added at the freeze** (from the fourth review's implementation notes; 62 acceptance tests in total):

| ID | Scenario | Expected |
| --- | --- | --- |
| QA-060 | Held-out data released for training under a policy exception | That evaluation set is permanently marked compromised for that buyer and use; later evaluation releases to them are blocked or labelled |
| QA-061 | Amendment pending while a run is in progress | Safety incidents, observations and time-sensitive measurements can still be recorded; only earnings and release eligibility wait |
| QA-062 | Dependencies upgraded after a release was built | The pinned generator image still runs, and the reference rebuild matches the original checksums |

**Added Dec 10 for the Slack payment workflow** (69 acceptance tests in total):

| ID | Scenario | Expected |
| --- | --- | --- |
| QA-063 | Slack message generated for a submission or payment | Contains only codes, counts, amount (payments channel) and a login link; no evidence, measurements, objectives or personal data |
| QA-064 | Slack is down when an event happens | Notification job retries; Fieldbook work continues; no duplicate posts once Slack recovers |
| QA-065 | Someone tries to approve data or payment from Slack | No approval path exists outside the app; links require login and the right role |
| QA-066 | Payment marked Released without proof of transfer or reference, or by a non-finance user | Refused |
| QA-067 | Payment released | Manufacturer gets email and in-app notices and can confirm receipt or dispute |
| QA-068 | Synthetic program event | Posted only to #fieldbook-demo |
| QA-069 | Agreement requires an invoice and none is uploaded | Payment can't be approved |

**Release gates:**

- **Gate 1, demo-ready:** all automated tests green; QA-001 to QA-005 and the full demo script pass on all four Playwright devices and on a real phone.
- **Gate 2, pilot-ready (before any real manufacturer):** every acceptance test passes. Security, data-integrity, payment-idempotency and export tests are mandatory. Real-device testing is done, the agreement is reviewed by a lawyer, the audit procedure is written, the exposure thresholds and Claude prompt are calibrated on real photos, and every M0-B business prerequisite is complete.
- **Gate 3, production:** a pilot with one manufacturer is completed and reviewed, with no open critical bugs.

## Build plan

The build runs in 16 milestones, each depending only on the ones before it, with no deadline-driven cuts. The whole workflow runs end to end early (M3, the vertical slice), so integration problems surface before the modules grow. A milestone is done only when its exit tests pass in CI and on a real device.

1. **M0-A: Technical prerequisites (start now).** Choose the hosts. Create the repository and three separate environments: demo (synthetic data only), staging and production. Draft the core schema, kept flexible enough to fit Sam's real protocol later. Define the synthetic Program 000 (coating durability under heat and humidity). Lay the security foundations. M0-B runs in parallel (see below). *Exit: hosts chosen, environments created, Program 000 defined; development can start.*
2. **M1: Foundations.** Repo, CI, PR template, local Supabase, identity migrations, access-rule test framework, audit log, job queue and worker skeleton with idempotency, Sentry, translation scaffolding. *Exit: CI green, including access-rule tests, QA-046 and QA-050.*
3. **M2: Access.** Invites, memberships and roles, MFA for admins and approvers, active-session checks, responsive app shell, installable PWA. *Exit: QA-001, QA-003.*
4. **M3: Vertical slice.** The thinnest complete journey on the real schema: synthetic Program 000 (its full design seeded, but the slice runs one condition only), one qualified manufacturer, one run, one QR-labelled sample, two observations (one showing a failure), data review and expert sign-off, the earning reaches a simulated payable state in the simulation ledger only, with no real ledger row (QA-053), and a release is built with its manifest. Each module is in its simplest form. *Exit: the slice passes end to end in CI and on a real phone. It becomes the demo and the backbone every later milestone extends.*
5. **M4: Experiment designer.** Program types, confidential data, locked model predictions, variables, design matrix and warnings, sampling plan, observation templates, every field type, units, guidelines, templates, preview, expert approval and re-approval, versioning. *Exit: QA-002, QA-004, QA-031, QA-033, QA-038.*
6. **M5: Manufacturers and agreements.** Capability profiles, qualification and escalation, device and connectivity checks, agreement templates with permitted uses, payment terms, clickwrap, amendments. *Exit: QA-025, QA-032, QA-051, QA-052, QA-061.*
7. **M6: Runs, samples and operator forms.** Today's work, targets and actuals, deviations, formulation tables, labels and scanning, custody, saved-vs-received states, shared devices, incidents, supervisor tools. *Exit: QA-006 to QA-009, QA-042, QA-043, QA-048.*
8. **M7: Evidence capture.** Camera, quality checks, upload queue, originals and derivatives, hashes, capture sessions, Claude review job, video frames. *Exit: QA-010 to QA-012, QA-023, QA-044.*
9. **M8: Observations and scheduling.** Schedules, windows, late limits, missed and unscheduled observations, reminders, checklists. *Exit: QA-013, QA-014, QA-034.*
10. **M9: Measurements and instruments.** Equipment and calibration, file upload, column mapping, parsing, excursions. *Exit: QA-028, QA-047.*
11. **M10: Review and verification.** Risk-sorted queue, data review, expert verification, graded annotations, revisions, disputes, evidence requests, audits. *Exit: QA-005, QA-015, QA-024, QA-029, QA-063 to QA-065, QA-068.*
12. **M11: Payments.** Ledger, payment terms, approvals with separation of duties, idempotency, reconciliation, early close, deposits, financial edge cases, earnings visibility. *Exit: QA-016, QA-017, QA-026, QA-027, QA-030, QA-040, QA-041, QA-045, QA-053, QA-054, QA-059, QA-066, QA-067, QA-069.*
13. **M12: Dataset Studio.** Inclusion policies, anonymisation, scientific sign-off, data rights review, training and held-out splits, release lifecycle, correction and recall, reproducible builds. *Exit: QA-018 to QA-020, QA-035 to QA-037, QA-039, QA-049, QA-055 to QA-058, QA-060, QA-062.*
14. **M13: Storage and retention.** Drive copy with verification, restore tests, archive policy. *Exit: QA-021, QA-022.*
15. **M14: Hardening and demo.** Full device matrix, real devices, performance and accessibility pass, security review, demo seed data and the labelled synthetic example release. *Exit: Gate 1.*
16. **M15: Pilot readiness.** Calibrate thresholds and the Claude prompt on real photos, lawyer-reviewed agreement and data rights terms, written audit procedure, operator onboarding guide, first manufacturer qualified. *Exit: Gate 2.*

**M0-B: Business prerequisites**, running in parallel with M1 onwards. These are required before any real program, so they gate Gate 2, not the prototype:

- Sam: Program 001 protocol (question, variables, schedule, failure criteria) and confirmed collaboration
- Ben: buyer deliverable, positioning and the contracting entity
- A qualified expert reviewer, and the criteria and grouping rules for held-out splits
- A legal reviewer for agreements, permitted uses and data rights
- A first manufacturer willing to be qualified
- A prospective buyer to validate the dataset format and usefulness
- Shared Drive and service account set up

If Sam's protocol arrives mid-build, it's added as a new program on the existing schema. A schema change is a migration with tests, never a rewrite.

**Engineering practices (not vibe-coded):**

- **Spec first.** Each PR links the section of this document it implements. If the code needs to differ from the spec, the spec is updated first.
- **Schema first.** Migrations, constraints and access rules are written and reviewed before screens. There are no hand edits in the Supabase dashboard.
- **Small PRs.** One feature or fix each, with a preview link and green checks.
- **Tests ship with the feature.** Negative and security cases are included, and every bug fix adds a regression test.
- **One shared validation module,** TypeScript strict mode, Zod at every boundary.
- **AI as a tool, not an author.** Claude can draft code, but every change is read, understood and tested before merging. If it can't be explained, it doesn't ship.
- **Decision records** in the repo for anything non-obvious.

## Feasibility and running costs

Every part is technically feasible on the chosen stack. The hard part is making them work together reliably, and the biggest uncertainties aren't technical: whether buyers want the data, whether manufacturers record it properly, and who provides expert review.

| Dimension | Assessment | Main risk | Mitigation |
| --- | --- | --- | --- |
| Technical | Feasible; known stack | Integration complexity (dynamic forms, media, jobs, ledger) | Milestones in dependency order; tests per milestone |
| Scientific | Depends on expert input | A protocol that produces unusable data | Sam's protocol first; expert approval before publish |
| Operational | Depends on adoption | Factories log poorly or fake data | Simple operator UX; quality-linked pay; audits from the pilot |
| Commercial | Unvalidated | Buyer demand and price not confirmed | Ask Ben what labs requested; show a synthetic release |
| Legal | Needs review | Agreement terms vary by country | Lawyer review before Gate 2 |

**Effort, re-estimated for v3.2** (planning estimates for one developer with AI assistance who also owns QA, infrastructure, deployment and documentation; not measured): the full spec is about **270–400 hours**, roughly **7–10 weeks at 40 hours a week**. That excludes waiting on outside approvals and the weeks real experiments take to run. The earlier 200–280 hour figure is withdrawn.

| Readiness level | What it means | Milestones | Cumulative estimate |
| --- | --- | --- | --- |
| Prototype-ready | The synthetic Program 000 runs end to end and is tested; demo-able | M0-A to M3 | About 70–100 hours |
| Pilot-ready | Safe for one real manufacturer on a real program: all 69 acceptance tests pass, Gate 2 met, M0-B done | M4 to M15 | About 270–400 hours |
| Production-ready | A pilot completed through at least one full observation cycle (e.g. 30+ days), findings fixed, Gate 3 met | After the pilot | Pilot length plus fixes |

No feature is described as implemented, tested or production-ready until code and passing tests show it.

**Running costs:** Supabase Pro includes 100 GB of file storage and 250 GB of egress for its base fee, with storage at about $0.021 per GB beyond that ([Supabase pricing](https://supabase.com/pricing)). Vercel, the worker host, email, Claude API usage and Sentry will be priced when the hosts are chosen in M0. The earlier "under $50/month" estimate was too low and is withdrawn (resolves REQ-13).

**How to judge value:** not by a promised dataset price, but by what Fieldbook saves and enables. For example, if it prevents five $10K runs from becoming unusable, that's $50K of reruns avoided (illustrative). Track: invalid-run rate, reruns, missed observations, review hours per run and time from run to release.

## Risks, open questions and decisions

The largest risks are commercial and scientific, not technical. The open questions below should be answered in M0, before the schema is finalised.

| Risk | Likelihood | Impact | Response |
| --- | --- | --- | --- |
| Buyers don't want this data, or not at the hoped price | Medium | High | Ask Ben what labs requested; validate with one buyer before scaling programs |
| Spec doesn't fit Sam's real experiment | Medium | High | Get her protocol in M0; build her program as the first one |
| No qualified expert reviewer | Medium | High | Name one in M0 (Sam, a contracted chemist or an expert network) |
| Manufacturers fake or rush data | Medium | High | Samples, evidence rules, flags, audits from the pilot, contract consequences |
| Factories refuse pay-at-completion | Medium | Medium | Configurable terms: deposit, per-run or milestones |
| Camera or upload behaviour differs across phones | Medium | Medium | Fallbacks, upload queue, real-device testing at every milestone |
| Integration bugs across jobs, media and money | Medium | High | Idempotent jobs, constraints, acceptance tests, release gates |
| Overlap with Sam's own Programathon entry | Low-medium | Medium | Resolved Dec 4: Sam confirmed her proposal needs a capture tool but doesn't build one (she'd outsource it), so the two work in tandem |

**Open questions:**

- [ ] Sam: which experiment, which variables and levels, which observation days, what counts as failure, what instruments?
- [ ] Ben: what format and fields did the OpenAI and Anthropic proposals assume? Is a platform plus a first program the right Programathon entry?
- [ ] Which legal entity signs agreements (Datafield, Tenkara Labs Inc. or another)? (REQ-17)
- [ ] Who provides expert review?
- [ ] Is "seller" the manufacturer? (Assumed yes: Datafield designs, manufacturers suggest fields.)
- [ ] Which hosts: GitHub org, Supabase org, Vercel team, worker host, email provider?
- [ ] Who reviews the agreement template legally, and for which countries?
- [ ] Default retention period for originals before archiving (default: never)?
- [ ] Payment approval threshold that needs a second approver?

**Added in v3.1** (these need answers from people, not from the spec):

- [ ] Who qualifies as an expert reviewer for Program 001, and what qualifications are required?
- [ ] Who performs the data rights review, and which uses (training, evaluation, redistribution, sublicensing) will manufacturers agree to?
- [ ] What share of runs is held out for evaluation, and who decides?
- [ ] What must buyers do when a release is recalled? This needs to go into the buyer license.
- [ ] What is the default minimum number of replicates per condition (the spec assumes 3)?
- [ ] Program 001: research question, target buyer and budget (Sam, Ben).

**Added Dec 10 (Slack payment workflow):**

- [ ] Finance: do manufacturers need to upload an invoice before payment, and which payment methods will finance use?
- [ ] Who holds the finance role, and who is in the Slack mention group for payments?
- [ ] Slack: confirm channel names, and who creates and installs the Fieldbook Slack app in the workspace.

**Decided:**

| Decision | Date |
| --- | --- |
| Web app on Vercel, installable; no app-store apps | Dec 4 |
| In-app camera with quality checks; originals kept unmodified | Dec 4 |
| Invite-only accounts; roles through memberships | Dec 4 |
| Signed agreement per assignment (clickwrap; e-signature later if needed) | Dec 4 |
| Pull requests, CI and Playwright required for every change | Dec 4 |
| Storage option C: Supabase as source of truth, Google Drive copy, verified archiving only | Dec 4 |
| Outcome and data quality are separate; pay and export follow data quality only | Dec 4 |
| Samples with QR labels and chain of custody | Dec 4 |
| Payment terms configurable per agreement; default is one payment at completion | Dec 4 |
| No deadline-driven scope cuts; build in dependency order with tests | Dec 4 |
| Claude flags evidence; people decide | Dec 3 |

## Programathon pitch

Present two things together: **Program 001**, which shows the commercial assignment is understood, and **Fieldbook**, which shows the infrastructure problem is solved. The single most convincing moment is a failed experiment being verified and paid, because the data is trustworthy. Don't spend time on logins, settings or individual form fields.

**3.5 minutes:**

1. **Problem (0:00–0:45).** In Ben's words: paying manufacturers is easy; getting them to record data adequately and tying pay to it is the hard part. Without that, longitudinal programs can't be sold.
2. **Commercial opportunity (0:45–1:30).** What we sell: expert-verified physical-world datasets, evaluation sets (model prediction vs. real outcome) and expert-annotated training data. Introduce Program 001 as the first program it would run (with Sam's agreement), then show the release folder from the synthetic example.
3. **Demo (1:30–2:45).** One experiment end to end: the design with variables and a model prediction → an operator scans a sample and logs actual conditions → a day-7 observation shows the coating blistering → the run is verified as **Failed** and still earns → the evaluation file shows the model predicted "stable." Skip logins and settings.
4. **Value and next steps (2:45–3:30).** Reusable for every program; turns factories into a data-generation network; next step is Sam's program as the first pilot.

**Hard questions:**

| Question | Answer |
| --- | --- |
| What exactly are we selling? | Proprietary, expert-verified experimental data. Fieldbook is how we produce it consistently. |
| Isn't this just a form builder? | A form collects answers. Fieldbook runs versioned experiments with samples, target vs. actual conditions, observations over weeks, evidence, expert review and quality-linked pay. |
| Why would a lab pay? | Models can't run physical experiments. This shows where their predictions break. Demand and price still need validating with a real buyer. |
| How do you know the data is real? | Sample labels in every photo, server timestamps, duplicate detection, random evidence requests, retained-sample re-testing, audits and contract consequences. No single control proves it; together they make cheating detectable and costly. |
| What if an experiment fails? | A properly recorded failure is valuable data, and it's paid in full. |
| How is this different from lab software? | Lab software runs one in-house lab. Fieldbook coordinates a paid network of outside factories and produces sellable datasets. |
| What stops a competitor copying it? | The app isn't the moat. The manufacturer network, validated protocols and accumulated data are. |
| Do we need hardware? | No. It accepts existing instrument files now; live sensors later. |

Demo data and the example release are synthetic and are labelled as such everywhere they appear.

## Revision history and QA resolutions

All 17 contradictions raised by the independent QA review are resolved in this version. Each row points to the section that now governs it.

**Version 3.1, Dec 10, 2026:** a targeted revision from the second independent QA review. The architecture, stack, engineering practices and release gates are unchanged; nothing was removed.

| Version | Date | Change |
| --- | --- | --- |
| 3.2 (frozen) | Dec 10, 2026 | Third-review clarifications: hard blockers, simulation ledger, M0-A and M0-B, deterministic releases, grouped splits, terms locked at commitment, effort re-estimate, QA-051 to QA-059. At the freeze: compromised-benchmark marking, capture never blocked by amendments, runnable generator versions, QA-060 to QA-062. Interface design section added at Rod's request. Approved change (Dec 10, option A): Slack notification and payment workflow, a finance role, proof-of-transfer upload, QA-063 to QA-069, EC-59 to EC-63 |
| 3.1 | Dec 10, 2026 | Second-review revision: mandatory expert approval, manufacturer qualification, design warnings, unscheduled observations, release recall, locked predictions, graded annotations, data rights review, financial edge cases, saved-vs-received states, M3 vertical slice, Program 001, QA-031 to QA-050 |
| 3 | Dec 4, 2026 | Rewritten as one authoritative spec after the first independent QA review. Outcome separated from data quality; samples, experiment designer, model-prediction record, instrument data, Dataset Studio, configurable payments, column-level confidentiality and verified archiving added; deadline-driven cuts removed |
| 2 | Dec 4, 2026 | Rod's 10 requirements: web app only, in-app camera, quality check, agreements, invite-only, PRs and Playwright, checklists, custom fields, pay at completion; storage option C |
| 1 | Dec 3, 2026 | First plan |

| Finding | Issue | Resolution | Section |
| --- | --- | --- | --- |
| REQ-01 | Out-of-range values blocked in one place, allowed in another | Only malformed or impossible values are blocked; out-of-range values are kept and flagged | Statuses |
| REQ-02 | Physical failure mixed up with invalid execution | Experiment outcome and data quality are separate statuses | Statuses |
| REQ-03 | Only runs scoring 100 were exportable | Explicit inclusion policy; failed runs included; partial runs by policy | Dataset Studio |
| REQ-04 | Field types "MVP" in one place, "Later" in another | All field types in scope | Experiment designer |
| REQ-05 | One role field despite multiple roles | Memberships with many roles each | Users, roles and access |
| REQ-06 | "One payment" yet deposits and corrections exist | Configurable terms and ledger states | Payments |
| REQ-07 | Late submissions unclear for scoring and pay | Late limit; late but verified counts normally | Statuses |
| REQ-08 | Copied-value detection both in scope and deferred | In scope as an automated flag | Review and verification |
| REQ-09 | Data review and scientific review not distinguished | Stage 2 data review; Stage 3 expert verification | Review and verification |
| REQ-10 | Production media needed a check-in | Evidence attaches to run, sample, observation or incident | Data model |
| REQ-11 | Correction and re-approval rules undefined | Revisions; return to review; unpaid earnings voided; reconciliation if paid | Review and verification |
| REQ-12 | Unit conversion both in and out of scope | In scope | Experiment designer |
| REQ-13 | Cost estimate too low | Withdrawn; priced when hosts are chosen | Feasibility and costs |
| REQ-14 | Real-device testing only after the pitch | At every milestone and in each release gate | Testing and QA |
| REQ-15 | "Fixed scope" yet features could slip | No deadline; a milestone completes only when its tests pass | Build plan |
| REQ-16 | Operators seeing contract values | Owner-only by default; owner can enable | Users, roles and access |
| REQ-17 | Company name and contracting entity | Brand is Datafield; signing entity to confirm in M0 | Risks and open questions |

**Second review (v3.1) findings and resolutions:**

| # | Finding | Resolution | Sections | Tests |
| --- | --- | --- | --- | --- |
| 1 | Expert approval was optional | Mandatory for real programs, re-approval for significant amendments, scientific sign-off before release | Experiment designer; Statuses; Dataset Studio | QA-031 |
| 2 | No manufacturer qualification | Capability profile, eligibility checklist, locked assignments, re-qualification | Manufacturer qualification | QA-032, QA-047 |
| 3 | Cross-site confounding | Design warnings, balanced allocation suggested, expert review | Experiment designer | QA-033 |
| 4 | Late observations lost | Unscheduled observations keep real timestamps; missed stays missed | Statuses | QA-034 |
| 5 | No recall after delivery | Release lifecycle, recipients, impact analysis, correction cases, reproducible builds | Dataset Studio | QA-035, QA-036 |
| 6 | Weak prediction reproducibility | Full configuration recorded, predictions locked, training and held-out splits | Experiment designer; Dataset Studio | QA-038, QA-039 |
| 7 | Expert explanations treated as facts | Four knowledge levels with confidence, evidence and alternatives | Review and verification | — |
| 8 | Data rights | Permitted uses in agreements; mandatory data rights review before release | Agreements; Dataset Studio | QA-037, QA-049 |
| 9 | Financial edge cases | Precision, rounding, locked rates, deposits, variances, reversals, duplicate references | Payments | QA-040, QA-041, QA-045 |
| 10 | Saved vs received unclear | Explicit states, unsent-work reporting, shared-device rules | Operator experience | QA-042, QA-043 |
| 11 | Integration discovered late | M3 vertical slice | Build plan | — |
| 12 | Missing tests | QA-031 to QA-050 added | Testing and QA | — |
| 13 | Platform vs. program blurred | Fieldbook and Program 001 kept separate; Program 001 details pending Sam, expert and buyer | Summary; Program 001; Pitch | — |

**Version 3.2, Dec 10, 2026: third review clarifications.** The third review approved the v3.1 direction and architecture for development and asked for implementation-level clarifications only. No modules were added and nothing was removed. This is the final planning revision; further changes come from building and validating.

| # | Clarification | Resolution | Sections | Tests |
| --- | --- | --- | --- | --- |
| 1 | Qualification overrides too permissive | Hard blockers (never overridable) vs. conditional requirements | Manufacturer qualification | QA-051, QA-052 |
| 2 | Synthetic earnings could reach real records | Separate simulation ledger, server and database enforcement, separate demo environment | Payments | QA-053, QA-059 |
| 3 | M0 could delay the prototype | M0-A technical (start now) and M0-B business (in parallel, gates the pilot) | Build plan; Testing and QA | — |
| 4 | Non-deterministic releases | Generator version, ordering, serialisation, precision and time conventions pinned; no build time in files | Dataset Studio | QA-055, QA-056 |
| 5 | Leakage within a sample or batch | Expert-defined grouped splits | Dataset Studio | QA-057, QA-058 |
| 6 | Amendments could change rates retroactively | Terms locked at run commitment; run-level amendments only by mutual agreement | Agreements; Payments | QA-054 |
| 7 | Effort estimate outdated | Re-estimated at 270–400 hours, with prototype, pilot and production readiness levels | Feasibility and costs | — |
| 8 | Negative tests | QA-051 to QA-059 added; existing 50 tests and gates kept | Testing and QA | — |
