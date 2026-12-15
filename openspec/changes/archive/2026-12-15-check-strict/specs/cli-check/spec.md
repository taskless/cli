## ADDED Requirements

### Requirement: Check --strict fails when a rule did not run

`taskless check` SHALL accept `--strict`. When it is set, the CLI SHALL exit with code 1, whatever the findings, if a rule the run was asked to run did not run:

- a runtime rule reported as skipped, for any reason; or
- every rule of an engine that had rules to run and is unavailable on the machine.

This SHALL take precedence over every requirement that leaves the exit code unchanged because rules were skipped, an engine was unavailable, or reconciliation could not complete. Each cause SHALL be named as an error on stderr in human output and as an entry in `failures` under `--json`, saying what did not run and why. `skipped` and `notices` SHALL be the same as without `--strict`.

With `--rule`, only the named rules SHALL count. A static rule that ran without verification ran, so it SHALL NOT fail a strict run. Without `--strict`, the exit code SHALL be unaffected by this requirement.

#### Scenario: Logged out with runtime rules

- **WHEN** a user runs `taskless check --strict` with no available token, runtime rules are present, and the scan produces zero results
- **THEN** the process SHALL exit with code 1
- **AND** under `--json`, `success` SHALL be `false` and `failures` SHALL name each skipped rule with its reason

#### Scenario: Logged out with only static rules

- **WHEN** a user runs `taskless check --strict` with no available token in a project with no runtime rules, and the scan produces zero results
- **THEN** the process SHALL exit with code 0

#### Scenario: An unreachable rule service fails a strict run

- **WHEN** an authenticated `check --strict` cannot reach the rule service and runtime rules are present
- **THEN** the process SHALL exit with code 1

#### Scenario: An unavailable engine fails a strict run

- **WHEN** `check --strict` runs in a project with Vale rules on a machine with no Vale binary
- **THEN** the process SHALL exit with code 1

#### Scenario: A skipped rule that was not selected does not count

- **WHEN** a user runs `taskless check --strict --rule=<static-rule>` logged out in a project that also has runtime rules, and the scan produces zero results
- **THEN** the process SHALL exit with code 0

#### Scenario: Every rule ran

- **WHEN** an authenticated `check --strict` runs every rule and no error-severity finding is produced
- **THEN** the process SHALL exit with code 0

## MODIFIED Requirements

### Requirement: Check skips runtime rules on unverified paths and reports the skip

`taskless check` SHALL skip a runtime rule's execution when it cannot validate the rule's
signature — logged out, `--anonymous`, or reconciliation cannot complete — and
`--dangerously-run-scripts` is not set. It SHALL report that runtime rules exist and were not
run, SHALL still run static rules on these paths, and SHALL NOT change the exit code because
rules were skipped unless `--strict` is set (see "Check --strict fails when a rule did not
run"). In human output the report SHALL be a notice; under `--json` it SHALL be an
additive, optional `skipped` array of `{ rule, reason }`, leaving the existing `success` and
`results` fields unchanged, so machine callers (for example CI) can detect that runtime rules
did not run.

#### Scenario: Logged-out check skips runtime rules

- **WHEN** a user runs `taskless check` without `--strict`, with no available token, and runtime rules are present
- **THEN** the CLI SHALL run static rules
- **AND** SHALL NOT execute any runtime rule's `check.ts`
- **AND** SHALL report that the runtime rules were skipped
- **AND** SHALL NOT change the exit code because rules were skipped

#### Scenario: Skipped runtime rules appear under --json

- **WHEN** runtime rules are skipped and `--json` is set
- **THEN** stdout SHALL include a `skipped` array of `{ rule, reason }` alongside the unchanged `success` and `results` fields

#### Scenario: Anonymous skips runtime rules while authenticated

- **WHEN** a user runs `taskless check --anonymous` while a token is available
- **THEN** the CLI SHALL skip runtime rules exactly as an unauthenticated `check`
