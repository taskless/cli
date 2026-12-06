## MODIFIED Requirements

### Requirement: check.ts execution is bounded by a timeout

The CLI SHALL bound each `check.ts` invocation with a wall-clock timeout and SHALL accept a
`--timeout=<seconds>` flag on `check` to override the default. When a `check.ts` exceeds the
timeout the CLI SHALL terminate it, record a single error-severity finding for that rule, and
continue executing the remaining rules — a runaway check SHALL NOT wedge the overall `check`
run.

#### Scenario: A hanging check is terminated at the timeout

- **WHEN** a runtime rule's `check.ts` runs longer than the effective timeout
- **THEN** the CLI SHALL terminate it and record a single error-severity finding for that rule
- **AND** SHALL continue executing the remaining rules

#### Scenario: --timeout overrides the default

- **WHEN** a user runs `taskless check --timeout=<seconds>`
- **THEN** the CLI SHALL use that value as the per-check wall-clock bound
