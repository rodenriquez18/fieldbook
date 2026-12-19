# 0009: Aligning with Sam's process protocol

- **Status:** Accepted (Rod, Dec 17, 2026: "continue building and aligning our app to Sam (very
  important)").
- **Source:** Sam's "Experiment example protocol" (wet granulation, Dec 16) and "Data capture
  catalog for process manufacturing" (WIP). Analysis: "Aligning Fieldbook with Sam's program
  design" (Dec 17).
- **Spec:** extends Experiment designer (variables, batch sheet) and Operator experience (logging a
  production run). Recorded as a v3.2 revision: the spec's four variable roles become five.

## What this covers (first part)

Changes that needed no business decision, in build order:

1. **Judgment calls.** A fifth variable role, `judgment`, beside independent, controlled, dependent
   and observed: the operator's own call (Sam: "the wet mix is done", what they saw and felt, how
   sure on 1 to 5). A new unit `rating 1-5` (its own dimension, never converted). A judgment
   recorded with the production log instead of at a step is a design warning
   (`judgment_without_moment`): it loses the moment of the call.
2. **Timed steps inside a run.** A process step can have a short title, be timed (the operator taps
   Start and Finish), have a planned duration in seconds, and record production fields at the moment
   it happens. Part of the design: locked on publish, copied to new versions, in the approval hash
   (versions without it hash as before). Design errors: a step records an unknown field, an
   observation field, or a field another step records.
3. **One clock.** Each step record keeps the device's start and finish and the gap between the
   device clock and the server's when it was sent (`device_offset_ms`). Values recorded at a step
   carry the step and the moment on the server's clock (`measurements.step_record_id`,
   `recorded_at`), so sensor files and video can be lined up later.

## Rules

- Steps are recorded once, only on a committed run, by the company's operators, supervisors or
  owner, after the guidelines are acknowledged and the model prediction is locked.
- Production can't be logged until every timed or recording step is recorded; the production log
  doesn't ask again for values given at a step. Plain instruction steps need no record.
- Step records are append-only. Values recorded at a step are corrected like any other value
  (revision with a reason).
- Only `record_run_step` links a value to a step: it names its own record for the rest of its
  transaction, and the link is checked against a record that same transaction wrote, by the same
  person, for a step that lists that field.
- A device clock more than a day off is refused ("set it to automatic time").

## Built since (Dec 17)

4. **Releases** (#162): `run_steps.csv` and `step_values.csv` (role `judgment` among them), steps
   with timing in `batch_recipes.json`; a corrected step value keeps its step and moment.
5. **Tests per sample kind** (#163): a check-in can be for one sample kind (or every kind, as
   before); "when" in days, weeks or months (a month is 365/12 days: 3 months is day 91, 24 months
   day 730); kind names unique per version; copies link by name; warning `sample_kind_untested`.
6. **Required equipment** (#164): a step can require its Tenkara-approved equipment; a company
   commits only when its register holds that model; warning `site_lacks_equipment`.
7. **Wet granulation template**: Sam's example as a program template (25 fields, base and four
   corners, 11 ingredients, 15 steps, 6 sample kinds, storage tests to 24 months). Her estimates stay
   labelled as estimates; a program made from it is a draft needing the usual approval. Units added:
   kg/kg, g/min, kN, kp, mEq.

8. **Sensors at each step** (#166): a logger's clock offset; readings during each step and at the
   moment of a judgment call; `step_sensors.csv`.
9. **Supplier certificate per lot** (#167): an ingredient can require a received lot with its
   certificate on file.
10. **Photos and short videos at a step**: a step can require a photo (the scale at weighing, the
    labels) and/or a short video (the hand squeeze call); sent from the step card, attached when the
    step is saved, counted on the reviewer's timeline.

11. **Steps recorded offline** (#169): a step saved without a connection waits on the phone
    (IndexedDB) and is sent when the phone is back online; the device time is read when it is sent,
    so the clock gap stays right.
12. **Parameter list** (#170): Sam's data capture catalog (271 parameters, batch and continuous) as
    a list designers start a field from; the designer still sets role, targets and limits.
13. **Sensor kit by QR** (#171): every machine has a QR label code (`EQ-` and 8 hex); the company
    scans the kit onto a run, which keeps each device and whether it was calibrated then;
    `run_equipment.csv` (type, model, owner, calibrated; no company names or serials).
14. **Phone clock gap on every photo, check-in and production log**: the app sends the device's
    clock in the `x-device-now` header when it sends; triggers keep device minus server (ms) once,
    on the record. No header keeps no gap (null). The reviewer sees "Phone clock 5 min fast" from a
    minute's gap. Chosen over new function arguments so the four existing functions keep their
    signatures; the steps keep theirs in `record_run_step`.

15. **Equipment check before the first batch** (program option): a designer turns it on; the
    company scans every machine and Tenkara sensor, confirms each is reading, and records the
    check; it passes when each is calibrated, every required approved machine is there and the
    phone's clock is within 2 minutes. Until a check passes, production can't be logged on that
    program at that company. Failed checks are kept with what failed. It checks the set-up, never
    results, so pay and export stay independent of outcome.

## Still open (need Rod or Sam)

Run order and amendments, operator and expert predictions, outside lab accounts, voice notes and
long video (consent, retention, storage), live sensor gateways, continuous processes. See the
analysis document.
