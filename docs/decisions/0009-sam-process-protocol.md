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

## Still open (need Rod or Sam)

Run order and amendments, operator and expert predictions, outside lab accounts, voice notes and
long video (consent, retention, storage), live sensor gateways, continuous processes. See the
analysis document.
