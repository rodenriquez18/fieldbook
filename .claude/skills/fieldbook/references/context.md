# Fieldbook: project context

Why Fieldbook exists, where it came from, and the decisions that shaped it. Read this once per session before working.

---

## 1. The company and the meeting

**Datafield** is the current name of the company (formerly Tenkara Labs / Tenkara AI, a B2B procurement platform sourcing specialty ingredients and chemicals). It is moving into **buying, producing and selling data**.

On **Dec 3, 2026**, the CEO **Ben (Benjamin Stern)** held an all-hands meeting explaining the new business model and launching an internal competition, the **Programathon**. The raw transcript is in `ben-meeting-transcript-2026-12-03.txt`. It's speech-to-text and imperfect: "Tankara"/"Trytenkara" = Tenkara, "Jonas" = Jonah, and "FormAlpha" is a mis-transcription, probably "frontier labs" or "form alpha".

### What Ben said the business is becoming

- Datafield is becoming **"in the business of selling data, but not in the traditional sense."**
- He calls the target model a **"Neo Lab"**: "a business whose business is to produce data." Datafield's angle is **industrials and manufacturing**, an edge "attractive to the frontiers."
- **Data supply today:** buying company corpora and targeted datasets, trade-data subscriptions (SourceReady, ImportYeti), and the ability to build tools that *record* new data. He gave examples: egocentric video from workers for robotics companies, and capturing RPM, temperatures and other production variables in factories.
- **A network of manufacturers** is central: they review where models fail, act as partners, and capture data in real time.

### Ben's product lines and horizons

| Horizon | Product | Ben's view |
| --- | --- | --- |
| Short term | Corpora / datasets | Revenue now, but "this space will get more and more crowded... margin will collapse as we've seen it in November already" |
| Medium term | RL environments and evals | Valuable, but every lab wants to automate it with synthetic data ("recursive self-improvement") |
| Long term | **Longitudinal workflows** | "The business product we're most bullish on... creates nice cushioning in a moat... the true blue definition of NeoLab" |

Also mentioned: **private data feeds** (e.g. live freight rates a lab would need to replace Flexport) and **tools/MCPs** (small metered capabilities that agents call, paid per use).

**Buyers:** frontier labs (Anthropic, OpenAI, Mistral; relationships with Cohere, Meta, Amazon), enterprises training their own models, agent builders, the government (an open RFP), hedge funds, groups like UL Prospector. At the time, proposals were out to OpenAI and Anthropic, hoping for a 7-figure order that would trigger a raise.

**Ben's theses:** models will absorb the app layer; every enterprise will run its own model; **capturing judgment and real outcomes is extremely valuable**; owning manufacturing leads into physical AI and robotics.

### Longitudinal workflows: the idea Fieldbook serves

The origin story: the office made a coffee slushie in a Ninja Creami from a ChatGPT recipe, and the heavy cream separated and clumped. The realisation: **AI-generated recipes and formulations often fail in the physical world, and nobody records what actually happens weeks later.** Sam added that crochet patterns from AI list plausible steps that don't produce the intended design: "it'll tell you the steps, but it doesn't tie to the outcome."

Ben's vision:
- Pay a network of **5-15 manufacturers** to run experiments, especially ones **pushed to their limits, where they are intended to fail**, and record everything over weeks.
- Use **experimental design**: "see how independent variables change, how dependent variables are affected by changes in independent variables."
- Sell the results to labs. Eventually Datafield becomes a **"tool call for experimentation"**: when a lab or researcher needs a physical-world experiment run, they come to Datafield's network.
- He considered opening a small factory but concluded "a partnership of like 5 or 10 or 15 manufacturers really provides a lot more useful data than just one independent business in a sterilized environment."

**Ben's rough economics** (a thesis, not validated demand; pricing was never discussed with any lab): about **$10,000 per batch**, **30-50 experiments** to reach a significant finding, **$300K-500K** cost, a possible sale price of **$1.5-2M or more**.

### The single most important quote for Fieldbook

When asked how hard it would be to get manufacturers on board, Ben said paying them to run a batch isn't the problem:

> "I think potentially the challenge is to get them to record the data adequately and then tie their payment to them."

**Fieldbook exists to solve exactly this problem.** It came from the CEO's own words; it isn't an invented need.

---

## 2. The Programathon (the competition that started this)

- Ben: "What we don't have is... data programs that we can pitch." The challenge is to **"create the very best data product or data proposal possible."**
- The deliverable can be **evals, RL environments, longitudinal workflow programs, corpora-derived insights, private data feeds or tools**: something near-ready that Datafield could pitch to buyers. Benchmarks were discouraged.
- **Format:** a 3.5-minute pitch plus 1.5 minutes of team questions. Equal votes; Ben competes too. A secret prize; the last place "sandbagging penalty" is eating something disgusting.
- **What he grades:** a rubric including **quality of the problem** and **completeness**. In February's hackathon Jonah won despite a "low-quality problem," because his solution was the most complete and polished. Completeness matters a lot.
- **Presentation rule:** "We do not want to be staring at a bunch of AI-written content." Presenters must know their idea and not rely on slides.
- **Pitch day:** Fri Dec 11, 2026. Rod's instruction is that **quality comes before the deadline**: build properly, and only demo what is actually built and tested.

---

## 3. Why Fieldbook, and why built this way

Rod explored several Programathon ideas and chose an **experiment-logging and verification platform for manufacturers**, because:

1. It solves the exact problem Ben named (adequate recording plus pay tied to data).
2. It serves the business line Ben is most bullish on (longitudinal workflows).
3. It's reusable: any future program (cosmetics, coatings, pharma processes, mechanical or aviation testing, which Ben also mentioned) becomes configuration, not a new app.

**Why not Google Forms, lab software or sensors alone?** Forms can't enforce protocols, track samples, schedule observations weeks later, verify evidence or tie pay to verified data. Lab software (LIMS/ELN) runs one in-house lab, not a paid network of external factories that produces commercial datasets. Sensor startups (e.g. ProSense) capture machine data but not the experiment, samples, payment or dataset. Fieldbook can ingest their files.

---

## 4. Sam's program, and how Fieldbook relates

**Sam (Sammy)** is a colleague working on a **longitudinal workflow program**: experiments that push formulations and processing conditions to their limits so AI models learn *why* things work or fail. Ben's examples were drug discovery, and comparing anionic surfactants (sodium lauryl sulfate vs sodium cocoyl isethionate) in shampoo under extreme processing.

**Dec 4, 2026:** Rod asked Sam whether her proposal already covers how data is captured and verified at factories. Her answer: her proposal says such capture is *needed* but doesn't build it ("I would have outsourced or had the experiment lead set this up, so mine's not a tool"). She said **her proposal could work in tandem with Fieldbook.**

Therefore:
- **Sam owns the science** (what to investigate, which experiments, which outcomes matter). **Fieldbook is the execution infrastructure** (how to run it at scale, collect reliable data, verify, compensate and deliver).
- **Program 001** (the first real program) will be built on Sam's protocol **only with her agreement and credit**. Until then it's a structure with pending fields. Never invent her science.
- **Program 000** is a **synthetic demo** in a different field (coating durability under heat and humidity), so demos never overlap her pitch. It's always labelled synthetic and can never be sold or paid.

---

## 5. How the plan evolved (and why it's frozen)

| Version | Date | What happened |
| --- | --- | --- |
| v1 | Dec 3 | First plan: a manufacturer logging app with check-ins, photos and payouts |
| v2 | Dec 4 | Rod's 10 requirements: web app only (PWA, no app stores), in-app camera and video, exposure check, per-program agreements, invite-only, PRs plus Playwright, checklists, custom fields, pay at completion, storage option C (Supabase plus a Google Drive copy) |
| v3 | Dec 4 | Rewritten after an independent QA review (7.2/10). Key fixes: **separate outcome from data quality** (pay for trustworthy data, not success), samples with QR labels and chain of custody, a real experiment designer (independent/controlled/dependent variables, design matrix, target vs actual), model-prediction records, instrument time-series, Dataset Studio, configurable payments, column-level confidentiality, verified archiving |
| v3.1 | Dec 10 | Second review (9.0/10): mandatory expert approval for real programs, manufacturer qualification, design warnings, unscheduled observations, dataset recall, locked reproducible predictions, graded expert annotations, data rights review, financial edge cases, saved-vs-received states, **M3 vertical slice**, Program 001 separated |
| v3.2 | Dec 10 | Third review (9.5/10): non-overridable hard blockers, simulation ledger for synthetic programs, M0-A/M0-B split, deterministic releases, grouped train/eval splits, terms locked at run commitment, effort re-estimated |
| v3.2 frozen | Dec 10 | Fourth review (9.8/10): **"Planning complete. Start building."** Final notes added (compromised-benchmark marking, capture never blocked by amendments, runnable generator versions, QA-060..062) plus the interface design section |
| Approved change | Dec 10 | Rod's Slack payment workflow (option A): Slack notifies (#fieldbook-review, #fieldbook-payments), every approval happens in Fieldbook, finance uploads proof of transfer, manufacturers notified by email and in-app; QA-063..069 |

The reviewer's closing advice: *stop expanding the scope; prove Fieldbook can produce one genuinely valuable, scientifically credible, commercially relevant dataset.* The next review will look at working code, the schema and test results, not documents.

**Effort estimate (planning, not measured):** prototype-ready (M0-A to M3) about 70-100 h; pilot-ready (through M15, Gate 2) about 270-400 h; production after a real pilot of at least one full observation cycle.

---

## 6. Positioning (use this language)

> Fieldbook is a physical-world experimentation platform that enables Datafield to turn a distributed network of manufacturers into a scalable data-generation network. It coordinates controlled experiments, captures production conditions and longitudinal outcomes, verifies supporting evidence, and ties manufacturer compensation to the quality of the data collected. The result is a repeatable pipeline for producing proprietary, expert-validated datasets that AI labs and enterprises can use to improve their understanding of real-world industrial processes.

**Three products from one experiment program:** a physical-outcome dataset · an evaluation set (locked model predictions vs verified outcomes) · expert-annotated training data (annotations graded as fact / interpretation / hypothesis / supported causal conclusion).

**The demo moment that matters most:** a failed physical experiment, properly documented, is verified and still earns (in the simulation ledger for the synthetic demo), then appears in the dataset release. That proves we understood what Ben meant by pushing experiments to their limits.

---

## 7. People

- **Ben (Benjamin Stern):** CEO. Owns the vision, the Programathon, buyer relationships and the contracting entity decision.
- **Sam (Sammy):** owns the science of the longitudinal program that will become Program 001.
- **Rod:** project owner and builder of Fieldbook. Final say on product decisions within the spec.
- **Jonah:** Head of Sales; won the previous hackathon and coaches the pitch.
- Other names in the transcript (Taylor, Violex Ming, Paul, Rosie) are teammates. They're not stakeholders in Fieldbook decisions.
