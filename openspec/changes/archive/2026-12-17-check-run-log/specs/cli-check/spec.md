## ADDED Requirements

### Requirement: An authenticated check reports its run to the organization

When `taskless check` is authenticated (a saved login token or `TASKLESS_TOKEN`) and its scan ran, the CLI SHALL send one `POST /cli/api/v2/runs` after writing its output. The body SHALL carry `orgId` and `repositoryUrl` resolved as reconcile resolves them, a fresh UUID `runId`, `cliVersion`, `environment` with a required `ci` and the CI `provider` when known, `git` with the commit and branch when known, `scope.diff` and `scope.rules` for `--diff` and `--rule`, `exitCode`, `durationMs`, `ruleCount` equal to `cli_check_completed`'s, and `summary` equal to the `check --json` `summary`, computed whether or not `--json` or `--summary` was passed. It SHALL NOT carry a path, source code, or a finding's message.

The report is not telemetry: `TASKLESS_TELEMETRY_DISABLED`, `DO_NOT_TRACK` and `"telemetry": false` SHALL NOT suppress it. A run that is not authenticated, or that passed `--local`, SHALL send nothing.

Sending SHALL be best-effort: bounded by a short timeout, retried at most once with the same `runId` for a transient failure, and a failure, refusal or timeout SHALL NOT change what `check` prints or its exit code.

#### Scenario: An authenticated run is reported

- **WHEN** a logged-in user runs `taskless check --json --rule=no-console` and the scan finds violations
- **THEN** the CLI SHALL post a run report whose `summary` equals the printed `summary`, whose `exitCode` equals the process exit code, and whose `scope` is `{ diff: false, rules: true }`

#### Scenario: The telemetry opt-out does not stop it

- **WHEN** `TASKLESS_TELEMETRY_DISABLED=1` is set and the run is authenticated
- **THEN** the CLI SHALL still post the run report

#### Scenario: Logged out or local, nothing is sent

- **WHEN** `check` runs with no token, or with `--local`
- **THEN** the CLI SHALL NOT post a run report

#### Scenario: A failing report changes nothing

- **WHEN** the service answers the run report with an error, or does not answer in time
- **THEN** `check` SHALL print the same output and exit with the same code as when the report succeeds
