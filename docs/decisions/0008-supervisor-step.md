# 0008: Supervisor step: hold, check, release

- **Status:** Accepted (Rod, Dec 16, 2026: option A).
- **Spec:** Operator experience ("Submit. If the program has a supervisor step, it goes to the
  supervisor first; otherwise it goes straight to review"); Roles (Supervisor: "review operators'
  drafts before submission"); Supervisor tools.

## Options

- **A (chosen): hold, check, release.** Tenkara turns the step on per program. An operator's
  production log and check-ins wait for the company's supervisor (or owner), who can fix a value
  (the usual correction, with a reason) and send it to Tenkara, or return it to the operator with a
  note. Tenkara can't review until it is sent. Deadlines and late deductions use the operator's
  submit time; a supervisor's return is not a correction.
- **B:** as A, but a submission counts as delivered only when the supervisor sends it, so a slow
  supervisor can make the run late.
- **C:** as A, for check-ins only; production logs go straight to Tenkara.
- **D:** visibility only: supervisors see and comment, nothing waits.

## Consequences

- `programs.supervisor_review` (off by default) and `supervisor_holds` (one per production log or
  check-in: with the supervisor, returned or sent). Holds are made by triggers when an operator
  submits, so every way of submitting is covered; supervisors' and owners' own work isn't held.
- Every Tenkara review decision (data, production, expert) is refused while anything on the run is
  with the supervisor (a trigger on `reviews`).
- Tenkara staff can still see held work, marked "With the supervisor", but can't act on it.
- A correction Tenkara asks for goes straight back to Tenkara when fixed (it is not held again).
