# CLI Check

## Purpose

The `taskless check` subcommand: how it validates a project's setup and runs the configured engines across the repository to report rule violations.

## Requirements

### Requirement: Check subcommand works without taskless.json

The `check` command SHALL NOT require `.taskless/taskless.json` to exist. The command SHALL only require the presence of ast-grep rule files, in the `sg` engine directory `.taskless/sg/rules/` or the pre-migration `.taskless/rules/`.

#### Scenario: Check succeeds without taskless.json

- **WHEN** a user runs `taskless check` in a directory with `.taskless/sg/rules/*.yml` files but no `taskless.json`
- **THEN** the CLI SHALL run the scanner against the committed `.taskless/sg/sgconfig.yml`

#### Scenario: Check exits cleanly with no .taskless/ directory

- **WHEN** a user runs `taskless check` in a directory without a `.taskless/` directory
- **THEN** the CLI SHALL print a message: "No rules configured. Create one with `taskless rule create`."
- **AND** the CLI SHALL exit with code 0

#### Scenario: Check exits cleanly with empty rules directory

- **WHEN** a user runs `taskless check` and no engine directory holds any rule files
- **THEN** the CLI SHALL print a warning that no rules were found
- **AND** the CLI SHALL exit with code 0

### Requirement: Check subcommand warns when no rules exist

The CLI SHALL check for the presence of YAML rule files in the `sg` engine directory `.taskless/sg/rules/`, and in the pre-migration `.taskless/rules/` where a project has not been migrated. When no rule files are found in either, the CLI SHALL warn the user and exit cleanly.

#### Scenario: No rule files in any rules directory

- **WHEN** a user runs `taskless check` and neither `.taskless/sg/rules/` nor `.taskless/rules/` contains `.yml` files
- **THEN** the CLI SHALL print a warning message indicating no rules were found
- **AND** the CLI SHALL exit with code 0

#### Scenario: Engine rules directory contains rule files

- **WHEN** a user runs `taskless check` and `.taskless/sg/rules/` contains one or more `.yml` files
- **THEN** the CLI SHALL proceed to run the scanner

#### Scenario: Only the pre-migration rules directory contains rule files

- **WHEN** a user runs `taskless check` and only `.taskless/rules/` contains `.yml` files
- **THEN** the CLI SHALL run the scanner against a generated config for that layout, so an unmigrated rule set still runs

### Requirement: Check subcommand executes ast-grep scan

The CLI SHALL execute `sg scan --config .taskless/sg/sgconfig.yml --json=stream` using `child_process.spawn` with `shell: true` for cross-platform binary resolution, reading the **committed** ast-grep config at `.taskless/sg/sgconfig.yml`. No `sgconfig.yml` is generated at check time. The `sg` binary SHALL be resolved from the `@ast-grep/cli` dependency via PATH. Reconciliation/run-set semantics for runtime rules are unchanged.

#### Scenario: ast-grep scan runs with the committed config

- **WHEN** the CLI executes the ast-grep scanner
- **THEN** it SHALL invoke `sg scan` with `--config .taskless/sg/sgconfig.yml` and `--json=stream`
- **AND** it SHALL NOT write or generate a config file
- **AND** the working directory for the spawned process SHALL be the resolved project directory

#### Scenario: ast-grep binary is not found

- **WHEN** the `sg` binary cannot be resolved from PATH
- **THEN** the CLI SHALL print an error message indicating ast-grep is not available
- **AND** the CLI SHALL exit with code 1

### Requirement: Check subcommand maps ast-grep output to CheckResult

The CLI SHALL parse the JSONL stream from `sg scan --json=stream` and map each match object to an internal `CheckResult` type. The `CheckResult` type SHALL include: `source` (string), `ruleId` (string), `severity` ("error" | "warning" | "info" | "hint"), `message` (string), `note` (optional string), `file` (string), `range` (start/end with line and column), `matchedText` (string), and `fix` (optional string).

#### Scenario: ast-grep match is mapped to CheckResult

- **WHEN** ast-grep outputs a JSON match object with `ruleId`, `severity`, `message`, `text`, `file`, and `range`
- **THEN** the CLI SHALL produce a `CheckResult` with `source` set to `"ast-grep"` and all other fields mapped from the match object

#### Scenario: ast-grep match with note and fix

- **WHEN** ast-grep outputs a match with `note` and `replacement` fields
- **THEN** the `CheckResult` SHALL include the `note` and `fix` values

### Requirement: Check subcommand formats human-readable output by default

When the `--json` flag is not set, the CLI SHALL format `CheckResult` items as human-readable diagnostic output to stdout. Each result SHALL display the file path with line and column, severity and rule ID, message, matched source text, and optional note.

#### Scenario: Human output for a single error

- **WHEN** the scanner produces one error-severity result in `src/utils.ts` at line 42 column 5
- **THEN** stdout SHALL include the file location, severity tag, rule ID, message, and matched text in a readable format

#### Scenario: Human output summary

- **WHEN** the scanner completes with results
- **THEN** stdout SHALL include a summary line with the count of issues by severity and the number of files scanned

#### Scenario: Human output with no issues found

- **WHEN** the scanner completes with zero results
- **THEN** stdout SHALL indicate that no issues were found

### Requirement: Check hides findings below error from human output in CI

When `CI` is `true` or `1` and `--include-warnings` is not set, the human output SHALL print only error-severity findings, and SHALL state how many findings it left out, by severity, and that `--include-warnings` shows them. When every finding was left out, the output SHALL say that no errors were found rather than that no issues were found. Any other value of `CI`, including an empty string, SHALL NOT hide anything. `--json` output SHALL carry every finding whatever `CI` is. The exit code SHALL be unaffected.

#### Scenario: Warnings are counted, not printed, in CI

- **WHEN** `CI=true` and the scan produces one error and one warning
- **THEN** stdout SHALL include the error and SHALL NOT include the warning
- **AND** stdout SHALL include `1 warning hidden in CI. Pass --include-warnings to show them.`
- **AND** the process SHALL exit with code 1

#### Scenario: Only warnings matched in CI

- **WHEN** `CI=1` and the scan produces only warnings
- **THEN** stdout SHALL begin with `No errors found.` followed by the hidden count
- **AND** the process SHALL exit with code 0

#### Scenario: --include-warnings shows them

- **WHEN** `CI=true` and `--include-warnings` is set
- **THEN** stdout SHALL include every finding and no hidden count

#### Scenario: JSON is unaffected

- **WHEN** `CI=true` and `--json` is set
- **THEN** `results` SHALL include findings of every severity

### Requirement: Check subcommand exit codes reflect error severity

The CLI SHALL exit with code 0 when no error-severity matches are found (including when only warnings, info, or hints exist) and no reconcile outcome below requires failure. The CLI SHALL exit with code 1 when at least one error-severity match is found. The CLI SHALL also exit with code 1, whatever the findings and in both human and `--json` modes, when a completed reconcile:

- returned a non-empty `entitlement.withheld`;
- returned an `unsafe` verdict for a rule of any engine, runtime included;
- returned an `sg` or `vale` rule in `unknown` carrying `copyOf`, or a rule of any engine carrying a `copyOf` the CLI cannot read; or
- left a reported rule unaccounted for (in none, or more than one, of `rules`, `unknown`, and `entitlement.withheld`).

The CLI SHALL also exit with code 1 when reconcile was attempted and the rule service rejected the token (`401 unauthorized`), since a rejected token means no rule was verified on this or any later run until the token is replaced. The CLI SHALL likewise exit with code 1 when the rule service answered `cli_upgrade_required`, since a CLI version the service no longer supports verifies no rule on this or any later run until it is upgraded. A reconcile that could not complete for any other reason, including a rule service that could not be reached, SHALL NOT change the exit code.

On an authenticated run that would reconcile, the CLI SHALL also exit with code 1 when two rule directories under different engines share an id. A logged-out run verifies nothing and does not fail on it. Under `--json`, `success` SHALL be `false` whenever the exit code is non-zero.

#### Scenario: Exit 0 when clean

- **WHEN** the scanner produces zero results
- **THEN** the process SHALL exit with code 0

#### Scenario: Exit 0 when only warnings

- **WHEN** the scanner produces results but none have severity "error"
- **THEN** the process SHALL exit with code 0

#### Scenario: Exit 1 when errors found

- **WHEN** the scanner produces at least one result with severity "error"
- **THEN** the process SHALL exit with code 1

#### Scenario: Exit 1 when a runtime rule is withheld for entitlement

- **WHEN** reconciliation returns a non-empty `entitlement.withheld` and the scan produces zero results
- **THEN** the process SHALL exit with code 1
- **AND** under `--json`, `success` SHALL be `false`

#### Scenario: Entitlement without a withheld file does not fail

- **WHEN** reconciliation returns `entitlement.runtimeSignatures: false` with an empty or absent `withheld`, and the scan produces zero results
- **THEN** the process SHALL exit with code 0

#### Scenario: Exit 1 when a static rule was edited

- **WHEN** reconciliation returns an `unsafe` verdict for an `sg` or `vale` rule and the scan produces zero results
- **THEN** the process SHALL exit with code 1

#### Scenario: Exit 1 when a runtime rule was edited

- **WHEN** reconciliation returns an `unsafe` verdict for a runtime rule and the scan produces zero results
- **THEN** the process SHALL exit with code 1
- **AND** under `--json`, `failures` SHALL name the rule and `success` SHALL be `false`

#### Scenario: Exit 1 when the token is rejected

- **WHEN** an authenticated `check` attempts reconciliation and the rule service answers `401 unauthorized`
- **THEN** the process SHALL exit with code 1 whatever the scan found
- **AND** the failure SHALL say that authentication was rejected and no rule was verified

#### Scenario: Exit 1 when the CLI version is no longer supported

- **WHEN** an authenticated `check` attempts reconciliation and the rule service answers `cli_upgrade_required`
- **THEN** the process SHALL exit with code 1 whatever the scan found
- **AND** the failure SHALL say that the service no longer supports this CLI version and no rule was verified
- **AND** the notice SHALL name the command that upgrades the CLI

#### Scenario: An unreachable rule service does not fail

- **WHEN** an authenticated `check` attempts reconciliation and the rule service cannot be reached, or answers with a retryable status, and the scan produces zero results
- **THEN** the process SHALL exit with code 0

#### Scenario: Exit 1 when a static rule is a copy of an issued rule

- **WHEN** reconciliation returns an `sg` or `vale` rule in `unknown` with `copyOf`, and the scan produces zero results
- **THEN** the process SHALL exit with code 1

#### Scenario: Exit 1 when a reported rule is unaccounted for

- **WHEN** a reported rule appears in none of `rules`, `unknown`, and `entitlement.withheld`
- **THEN** the process SHALL exit with code 1

#### Scenario: Missing does not fail

- **WHEN** reconciliation returns only `run` and `missing` verdicts and the scan produces zero results
- **THEN** the process SHALL exit with code 0

### Requirement: Check subcommand respects global working directory flag

The `check` subcommand SHALL use the resolved working directory from the global `--dir` flag (or `process.cwd()` if not specified) as the target directory for `.taskless/` validation and scanner execution.

#### Scenario: Check uses custom directory

- **WHEN** a user runs `taskless check --dir=/path/to/repo`
- **THEN** `.taskless/` validation and scanning SHALL operate on `/path/to/repo`

#### Scenario: Check defaults to current directory

- **WHEN** a user runs `taskless check` without `--dir`
- **THEN** `.taskless/` validation and scanning SHALL operate on `process.cwd()`

### Requirement: Check accepts positional path arguments

The `check` subcommand SHALL accept zero or more positional path arguments. When zero paths are passed, the CLI SHALL scan the full project directory (existing behavior). When one or more paths are passed, the CLI SHALL forward those paths to `sg scan` so that only the specified files and directories are scanned. Paths SHALL be treated relative to the resolved working directory (`--dir` / `process.cwd()`).

Before forwarding, the CLI SHALL silently drop any path that does not exist on disk at invocation time. This lets CI pipelines pipe raw git-diff output directly (e.g. `taskless check $(git diff --name-only main...HEAD)`) without pre-filtering deleted files. If every supplied path is filtered out and the original argument list was non-empty, the CLI SHALL exit with code 0 and print no matches (interpreted as "nothing changed, nothing to scan").

#### Scenario: Zero path arguments scans the whole project

- **WHEN** a user runs `taskless check`
- **THEN** `sg scan` SHALL be invoked without any trailing path arguments
- **AND** the scan SHALL cover the entire resolved working directory

#### Scenario: Explicit paths limit the scan

- **WHEN** a user runs `taskless check src/foo.ts src/bar.ts`
- **AND** both files exist on disk
- **THEN** `sg scan` SHALL be invoked with `src/foo.ts` and `src/bar.ts` as trailing arguments
- **AND** the scan SHALL NOT include files outside those two paths

#### Scenario: Non-existent paths are silently filtered

- **WHEN** a user runs `taskless check src/present.ts src/deleted.ts`
- **AND** `src/present.ts` exists but `src/deleted.ts` does not
- **THEN** the CLI SHALL forward only `src/present.ts` to `sg scan`
- **AND** SHALL NOT error on the missing path

#### Scenario: All paths filtered out exits cleanly

- **WHEN** a user runs `taskless check src/deleted-a.ts src/deleted-b.ts`
- **AND** neither file exists on disk
- **THEN** the CLI SHALL exit with code 0
- **AND** SHALL NOT invoke `sg scan`
- **AND** SHALL report no results (empty results array in JSON mode)

#### Scenario: Relative paths resolve against the working directory

- **WHEN** a user runs `taskless check --dir=/path/to/project src/foo.ts`
- **AND** `/path/to/project/src/foo.ts` exists
- **THEN** the CLI SHALL treat `src/foo.ts` as relative to `/path/to/project`
- **AND** SHALL forward that relative path to `sg scan` with `cwd = /path/to/project`

#### Scenario: Directory paths are accepted

- **WHEN** a user runs `taskless check src/`
- **AND** `src/` is a directory
- **THEN** the CLI SHALL forward `src/` to `sg scan`
- **AND** the scan SHALL cover files under that directory

### Requirement: Check accepts --anonymous as a no-op

The `taskless check` command SHALL accept the global `--anonymous` flag (per the `cli`
capability). Because `check` reconciles against the Taskless API when authenticated,
`--anonymous` SHALL force the logged-out path: it SHALL suppress the reconcile network call
and run all local static rules. Aside from forcing the logged-out path, `--anonymous` SHALL NOT
change scan behavior, output shape, or exit codes relative to an unauthenticated `check`. The
not-verified notice SHALL name `--anonymous` as its cause rather than authentication, and SHALL
be omitted when the project has no runtime rules (see the requirement on unverified runs).

#### Scenario: check --anonymous skips reconciliation

- **WHEN** a user runs `taskless check --anonymous`
- **THEN** the CLI SHALL NOT call `POST /cli/api/v2/reconcile`
- **AND** SHALL scan all local static rules

#### Scenario: check --anonymous matches an unauthenticated check

- **WHEN** a user runs `taskless check --anonymous`
- **THEN** its scan behavior, output shape, and exit code SHALL match `taskless check` run with
  no available token
- **AND** only the not-verified notice SHALL differ: its cause and remedy, and its absence when
  the project has no runtime rules

### Requirement: Check error output uses standardized error envelope

When `taskless check --json` exits with an error, the output SHALL conform to the standardized error envelope `{ "ok": false, "code": "<CODE>", "message": "<...>" }` per the `cli` capability requirements. Existing success-shape requirements for `--json` are unchanged.

#### Scenario: check --json error uses standardized envelope

- **WHEN** `taskless check --json` fails (e.g. ast-grep invocation error)
- **THEN** stdout SHALL contain a JSON object matching the standardized error envelope
- **AND** SHALL include a stable `code` field (e.g. `SCAN_FAILED` if added to the enum)

### Requirement: Check selects what it runs from auth state

`taskless check` SHALL NOT require authentication, and it SHALL choose what it verifies from
the current auth state. When a token is available and `--anonymous` is not set, the CLI SHALL
reconcile **every** rule (ast-grep, Vale, and runtime) and apply the verdict policy of the
`cli-rule-reconciliation` capability. When no token is available, when `--anonymous` is set, or
when reconciliation cannot complete, the CLI SHALL run every static rule (ast-grep and Vale)
unverified and SHALL skip runtime execution unless `--dangerously-run-scripts` is set. The
unauthenticated path SHALL succeed with no network access. It SHALL report that the rules were
not verified as an informational notice ("Check names the remedy when rules run unverified"),
and SHALL NOT fail or change the exit code because no token is available.

#### Scenario: Unauthenticated check runs static rules and skips runtime rules

- **WHEN** a user runs `taskless check` with no available token
- **THEN** the CLI SHALL scan all static rules
- **AND** SHALL NOT call `POST /cli/api/v2/reconcile`
- **AND** SHALL skip runtime rules
- **AND** SHALL emit the not-verified notice naming `auth login`, without changing the exit code

#### Scenario: Authenticated check reconciles runtime rules

- **WHEN** a user runs `taskless check` with an available token and without `--anonymous`
- **THEN** the CLI SHALL reconcile its ast-grep, Vale, and runtime rules in one request
- **AND** SHALL run or execute each rule according to its verdict

#### Scenario: Anonymous forces the logged-out path

- **WHEN** a user runs `taskless check --anonymous` while a token is available
- **THEN** the CLI SHALL behave exactly as an unauthenticated `check` (static rules run, runtime rules skipped, no reconcile call)

#### Scenario: Logged out, an edited static rule still runs

- **WHEN** a user runs `taskless check` with no available token and an issued sg or vale rule has been edited
- **THEN** the edited rule SHALL run with no signature enforcement
- **AND** runtime rules SHALL be skipped
- **AND** the exit code SHALL NOT change because the rule was edited

#### Scenario: Logged in, an edited rule of any engine does not run

- **WHEN** an authenticated `check` reconciles and a rule of any engine is `unsafe`
- **THEN** that rule SHALL NOT run or execute

### Requirement: Check reconciles rule files before scanning

`taskless check` SHALL reconcile before running any rule whenever a bearer token and a
`repositoryUrl` are resolvable and `--anonymous` is not set. It SHALL snapshot the rules tree,
report every rule directory from the snapshot to `POST /cli/api/v2/reconcile` (per the
`cli-rule-reconciliation` capability), remove from the snapshot every rule its verdict
excludes, and only then assemble engine configs and run.

#### Scenario: Only rules with a blessed check.ts execute

- **WHEN** a user runs `taskless check` while authenticated and reconciliation returns `run` for some rules, `unsafe` for a static rule, and `unknown` for a runtime rule
- **THEN** the CLI SHALL run the `run` rules
- **AND** SHALL NOT run the `unsafe` static rule
- **AND** SHALL NOT execute the `unknown` runtime rule

### Requirement: Check degrades to a local scan when reconciliation cannot complete

`taskless check` SHALL NOT fail solely because an attempted reconciliation cannot complete,
with two exceptions: a `401` that rejects the token, and a `cli_upgrade_required` answer, fail
the run (see "Check subcommand exit codes reflect error severity"), because each is a fact about
this run's credentials or CLI version rather than an outage. When a token is available and `--anonymous` is not set but
reconciliation cannot complete (no resolvable git remote, the endpoint unreachable, a `401`, a
`404 organization_not_found`, a `cli_upgrade_required` answer, or a transport error), the CLI SHALL warn that rule verification could not be performed, SHALL run
every **static** rule from the snapshot unverified, and SHALL **skip runtime rules** unless
`--dangerously-run-scripts` is set. Except for a rejected token or a retired CLI version, the CLI SHALL NOT exit with a
non-zero code solely because reconciliation failed, and the warning SHALL be suppressed under
`--json`.

#### Scenario: Endpoint unreachable degrades static and skips runtime

- **WHEN** an authenticated `check` attempts reconciliation and the endpoint is unreachable or returns an error
- **THEN** the CLI SHALL warn that verification could not be performed
- **AND** SHALL scan all static rules
- **AND** SHALL NOT execute any runtime rule's `check.ts`
- **AND** SHALL NOT exit with a non-zero code solely due to the reconcile failure

#### Scenario: A rejected token degrades the same way and fails

- **WHEN** an authenticated `check` attempts reconciliation and the endpoint answers `401 unauthorized`
- **THEN** the CLI SHALL scan all static rules unverified
- **AND** SHALL NOT execute any runtime rule's `check.ts`
- **AND** SHALL exit with code 1

#### Scenario: A retired CLI version degrades the same way and fails

- **WHEN** an authenticated `check` attempts reconciliation and the endpoint answers `cli_upgrade_required`
- **THEN** the CLI SHALL scan all static rules unverified
- **AND** SHALL NOT execute any runtime rule's `check.ts`
- **AND** SHALL exit with code 1

#### Scenario: Degrade warning is suppressed under --json

- **WHEN** the CLI degrades and `--json` is set
- **THEN** stdout SHALL contain the machine JSON shape (`{ success, results }` plus the additive optional `skipped` array for the skipped runtime rules)
- **AND** SHALL NOT contain the human-readable degrade warning

### Requirement: Check dispatches static and runtime rules to distinct executors

`taskless check` SHALL dispatch rules to distinct executors by their engine directory: **ast-grep** rules under `.taskless/rules/sg/` via the ast-grep scanner, **Vale** rules under `.taskless/rules/vale/` via the Vale runner (per the `cli-vale-rule-engine` capability), and **runtime** rules under `.taskless/rules/runtime/` via the runtime harness (per the `cli-runtime-rule-execution` capability). Findings from all executors SHALL be aggregated into the same result set and SHALL count toward the exit code identically.

#### Scenario: Mixed corpus runs all executors

- **WHEN** `.taskless/rules/sg/` contains ast-grep rules, `.taskless/rules/vale/` contains Vale rules, and `.taskless/rules/runtime/` contains runtime rules
- **THEN** the CLI SHALL run ast-grep rules through `sg scan`, Vale rules through the Vale runner, and runtime rules through the runtime harness
- **AND** SHALL merge their findings into one result set

### Requirement: Check runs runtime rules only on a signature-validated path

`taskless check` SHALL execute a runtime rule's `check.ts` only when reconciliation returned a
`run` verdict for that rule, or when `--dangerously-run-scripts` is set. An API key SHALL be
treated identically to an interactive token. On any path where the rule was not validated —
logged out, `--anonymous`, a reconciliation that cannot complete, or a verdict other than
`run` — the CLI SHALL NOT execute the rule's `check.ts`.

#### Scenario: Authenticated check runs blessed runtime rules

- **WHEN** an authenticated `check` reconciles and a runtime rule's verdict is `run`
- **THEN** the CLI SHALL execute that runtime rule through the harness

#### Scenario: A rule whose check.ts is not blessed is withheld

- **WHEN** reconciliation returns `unsafe` for a runtime rule, lists it in `unknown`, or withholds it for entitlement
- **THEN** the CLI SHALL NOT execute that runtime rule
- **AND** SHALL report it as skipped with a reason naming the verdict

#### Scenario: API key behaves like a token

- **WHEN** `check` runs with an API key
- **THEN** the CLI SHALL reconcile and run validated runtime rules exactly as with an interactive token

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

### Requirement: Check accepts --dangerously-run-scripts to run runtime rules without server validation

`taskless check` SHALL accept a `--dangerously-run-scripts` flag that runs **all** rules without
server validation, regardless of auth state.
When the flag is set the CLI SHALL NOT reconcile — it SHALL skip the network entirely (matching
how `--anonymous` forces the no-network path), SHALL compute and enforce no signatures for any
engine, run every present static rule, and execute every present runtime rule. The CLI SHALL
emit a prominent warning that runtime rule code is being executed unverified. The flag SHALL be
the only way to execute runtime rules on an unverified path.

#### Scenario: Dangerously-run-scripts executes runtime rules offline

- **WHEN** a user runs `taskless check --dangerously-run-scripts` with no available token
- **THEN** the CLI SHALL execute the present runtime rules' `check.ts`
- **AND** SHALL emit a warning that runtime rule code ran unverified

#### Scenario: Warning is suppressed under --json

- **WHEN** `--dangerously-run-scripts` and `--json` are both set
- **THEN** stdout SHALL contain only the existing `{ success, results }` JSON shape
- **AND** the unverified-execution warning SHALL NOT appear in stdout

#### Scenario: No signature is enforced while logged in

- **WHEN** an authenticated user runs `taskless check --dangerously-run-scripts` and an issued vale rule has been edited
- **THEN** the CLI SHALL NOT call reconcile
- **AND** the edited rule SHALL run
- **AND** the exit code SHALL NOT change because the rule was edited

### Requirement: Check runs engines concurrently and merges their results

`taskless check` SHALL run its per-engine executors concurrently and merge their `CheckResult`s into a single result set. A missing or unavailable engine SHALL NOT abort the others; its absence SHALL be reported while the remaining engines still produce results.

#### Scenario: ast-grep and Vale run concurrently and merge

- **WHEN** `.taskless/sg/` and `.taskless/vale/` both contain rules
- **THEN** the CLI runs both engines concurrently and returns one merged result set whose findings count toward the exit code identically

#### Scenario: One engine unavailable, others proceed

- **WHEN** the `vale` binary is unavailable but `.taskless/sg/` has rules
- **THEN** the CLI reports the Vale engine as unavailable and still returns ast-grep results

### Requirement: Check restricts the run to named rules with --rule

The `check` subcommand SHALL accept a `--rule=<id>` flag, repeatable, naming the rules the run is restricted to. When `--rule` is absent the run SHALL be unchanged. When one or more are given, the CLI SHALL report findings only for the named rules, and for each named rule SHALL report exactly what an unfiltered `check` over the same paths would have reported for it: the same walk, the same exclusions (`.taskless/`, `.git/`, git-ignored paths, converter-dependent formats), and the same per-rule scope.

A rule id is the name of a rule's directory under `.taskless/rules/<engine>/`. The filter SHALL apply to every engine. An id whose rule directory exists under more than one engine SHALL select the rule under each of them. An id that names no rule directory under any engine SHALL be refused: the CLI SHALL exit with code 1 and report the error code `RULE_NOT_FOUND` naming the unresolved id, and SHALL NOT run any engine.

`--rule` SHALL NOT widen what may run. A runtime rule named by `--rule` SHALL remain subject to the signature-validated path, and SHALL be reported as skipped on an unverified path exactly as it would be in an unfiltered run.

#### Scenario: A single --rule narrows the run to that rule

- **WHEN** a user runs `taskless check --rule=<id>` in a project with rules beyond `<id>`
- **THEN** the results SHALL contain findings for `<id>` only
- **AND** they SHALL be the findings an unfiltered `taskless check` reports for `<id>`

#### Scenario: Repeated --rule unions the named rules

- **WHEN** a user runs `taskless check --rule=a --rule=b`
- **THEN** the results SHALL contain the findings for `a` and the findings for `b`, and no others

#### Scenario: The filter applies to both static engines

- **WHEN** a user names an ast-grep rule with `--rule`, and separately names a Vale rule
- **THEN** each run SHALL report that rule's findings over the whole project
- **AND** a Vale rule SHALL be measured under its own config's matchers, not over every file Vale can read

#### Scenario: Whole-project exclusions still apply under --rule

- **WHEN** a user runs `taskless check --rule=<id>` with no positional paths in a project with git-ignored directories
- **THEN** the CLI SHALL NOT report findings from `.taskless/`, `.git/`, or git-ignored paths

#### Scenario: A refused sibling config refuses a filtered run too

- **WHEN** a user runs `taskless check --rule=<id>` in a project where a DIFFERENT Vale rule's config is rejected by the config schema
- **THEN** the CLI SHALL refuse the Vale engine and exit non-zero, exactly as an unfiltered `taskless check` does
- **AND** the refusal SHALL name the rejected rule even though `--rule` did not select it

#### Scenario: An unknown rule id is refused

- **WHEN** a user runs `taskless check --rule=<id>` and no engine directory holds a rule directory named `<id>`
- **THEN** the CLI SHALL exit with code 1
- **AND** under `--json` stdout SHALL carry the standardized error envelope with code `RULE_NOT_FOUND` and a message naming `<id>`
- **AND** the CLI SHALL NOT run any engine

#### Scenario: An id held by two engines selects both rules

- **WHEN** a user runs `taskless check --rule=<id>` and `<id>` names a rule directory under two engines
- **THEN** the CLI SHALL run both rules and SHALL report the findings of each, distinguished by the `source` field

#### Scenario: --rule does not bypass the runtime signature gate

- **WHEN** a user runs `taskless check --rule=<id>` where `<id>` is a runtime rule and the run is on an unverified path
- **THEN** the CLI SHALL NOT execute that rule's `check.ts`
- **AND** SHALL report it as skipped exactly as an unfiltered `check` would

#### Scenario: --rule leaves positional path arguments intact

- **WHEN** a user runs `taskless check --rule=<id> src/foo.ts`
- **THEN** the CLI SHALL treat `src/foo.ts` as the path to scan and `<id>` as the rule filter
- **AND** SHALL NOT treat `<id>` as a path

### Requirement: Notices render one marker per notice and publish as a flat list

`check` SHALL carry advisory messages as an ordered list in which one element is one notice, and SHALL NOT join several notices into one element.

In human output the CLI SHALL prefix EVERY line it prints of a notice with the `Notice: ` marker, including the second and later lines of a notice that spans lines. A notice may legitimately span lines — an engine's own diagnostic output is passed through as written — so a marker on the first line alone leaves the rest reading as unlabelled stray output, which is the failure this requires against.

Every notice the run reports SHALL be marked alike, whichever stage produced it — runtime planning or engine dispatch. `--json` merges both into one `notices` array, so text output that marked one source and not the other made the same message look like two different kinds of thing depending on which list it arrived on.

Under `--json` the `notices` array SHALL be flat: each element SHALL be exactly one notice. A consumer SHALL NOT be required to split an element on a separator, because no separator between notices is published and none is part of the contract.

A notice SHALL NOT affect the exit code.

#### Scenario: Two independent advisories each get their own marker

- **WHEN** a `check` run produces two independent notices and human output is rendered
- **THEN** each notice SHALL be printed on its own line behind its own `Notice: ` marker

#### Scenario: Every line of a multi-line notice is marked

- **WHEN** a single notice spans several lines and human output is rendered
- **THEN** the CLI SHALL print each of its lines behind a `Notice: ` marker

#### Scenario: A runtime plan notice is marked like an engine notice

- **WHEN** runtime planning reports a notice and human output is rendered
- **THEN** the CLI SHALL print it behind the same `Notice: ` marker it gives an engine's notice

#### Scenario: A machine consumer receives one notice per element

- **WHEN** a `check --json` run produces two independent notices
- **THEN** the `notices` array SHALL hold two elements, one notice each

#### Scenario: Nothing to say publishes nothing

- **WHEN** a `check` run produces no notices
- **THEN** human output SHALL print no `Notice: ` line
- **AND** `--json` SHALL omit the `notices` field

### Requirement: Check reports runtime rules withheld for entitlement as a plan outcome

When reconciliation completes and returns a non-empty `entitlement.withheld`, `taskless check` SHALL NOT execute any withheld rule, SHALL report each local runtime rule whose `ruleId` appears in `withheld` as skipped with a reason stating that runtime rules are not included in the organization's plan, and SHALL NOT describe it as unsafe, unknown, drifted, or tampered. The human output SHALL include one notice naming the withheld rules, the `entitlement.reason`, and the `entitlement.upgradeUrl` when present. Under `--json`, the output SHALL carry an additive, optional `entitlement` object with `runtimeSignatures`, `reason`, `upgradeUrl`, and `withheld` (the local rule names), present only when reconciliation returned `runtimeSignatures: false`. This is a verified outcome and SHALL NOT be treated as one of the unverified paths that leave the exit code unchanged.

#### Scenario: Withheld rule is named with its cause

- **WHEN** an authenticated `check` reconciles and `entitlement.withheld` lists runtime rule `no-env-leak-3fa9c21b`
- **THEN** `no-env-leak-3fa9c21b` SHALL NOT execute
- **AND** its skip reason SHALL state that runtime rules are not included in the plan
- **AND** its skip reason SHALL NOT mention unsafe, unknown, or drift

#### Scenario: Upgrade URL is shown once

- **WHEN** two runtime rules are withheld and `entitlement.upgradeUrl` is present
- **THEN** the human output SHALL print the upgrade URL exactly once, in one notice naming both rules and the reason

#### Scenario: Entitlement appears under --json

- **WHEN** a runtime rule is withheld and `--json` is set
- **THEN** stdout SHALL include `entitlement` with `runtimeSignatures: false`, `reason`, `upgradeUrl`, and `withheld` naming the rule
- **AND** `skipped` SHALL still list the rule with its plan reason

#### Scenario: A server without the entitlement object is unchanged

- **WHEN** reconciliation returns `entitlement: { runtimeSignatures: true }`, or (against its schema) no `entitlement` object at all
- **THEN** `check --json` SHALL omit the `entitlement` field
- **AND** no rule SHALL be skipped for its plan

#### Scenario: Degrade paths still never fail

- **WHEN** `check` runs logged out, with `--anonymous`, or reconciliation cannot complete
- **THEN** the exit code SHALL NOT change because runtime rules were skipped, as before this change

### Requirement: Check never writes to the rules tree

`taskless check` SHALL NOT create, modify, or delete anything under `.taskless/rules/`. It
SHALL NOT call restore, rollback, or rule fetch. For an `unsafe` or `missing` verdict it SHALL
name how to repair the rule: `taskless rule restore <ruleId>`, or, when the organization's
plan is known to exclude rule recovery, the git steps for the rule's directory (see
`cli-rule-recovery`, "Recovery suggestions follow the plan"). The only files
`check` writes under `.taskless/` SHALL be under `.taskless/.run/`.

#### Scenario: An edited rule is reported, not repaired

- **WHEN** reconciliation returns `unsafe` for a rule, and the organization's plan is not known to exclude rule recovery
- **THEN** `.taskless/rules/` SHALL be byte-identical before and after the run
- **AND** the output SHALL name `taskless rule restore <ruleId>`

#### Scenario: A missing rule is not fetched

- **WHEN** reconciliation returns `missing` for a rule
- **THEN** `check` SHALL NOT call any restore or fetch endpoint
- **AND** SHALL NOT create the rule's directory

#### Scenario: An edited rule on a plan without recovery is reported with git steps

- **WHEN** reconciliation returns `unsafe` for a rule and the organization's `restoreRules` entitlement is `false`
- **THEN** `.taskless/rules/` SHALL be byte-identical before and after the run
- **AND** the output SHALL give the git steps for the rule's directory and SHALL NOT name `taskless rule restore`

### Requirement: Each check run works in its own run directory

`taskless check` SHALL do its work (the snapshot, the assembled engine configs, and its logs)
in a directory of its own, `.taskless/.run/<runId>/`, where `<runId>` is unique per run and
sorts by start time. Two runs SHALL never share a run directory. The directory SHALL hold an
`owner` record naming the process and host using it, and the logs `engine.log` (the plan: what
was copied, reported, judged, excluded, and run), `sg.log` and `vale.log` (each engine's
command line, output, and exit code), and `runtime.log` (each runtime rule's duration,
findings, and any error). No log SHALL contain a credential. The CLI SHALL remove the run
directory when the run ends, whether it succeeded or failed, and on SIGINT or SIGTERM, unless
`--preserve-logs` is set. `.taskless/.run/` SHALL ignore itself with its own `.gitignore`, so
that no run rewrites a tracked file. `rule restore` SHALL take its snapshot the same way.

#### Scenario: Concurrent runs do not disturb each other

- **WHEN** several `taskless check` runs execute at the same time in one project
- **THEN** each SHALL report the same findings it reports alone
- **AND** none SHALL read another's snapshot

#### Scenario: Nothing is left behind

- **WHEN** a `taskless check` run ends, successfully or not, without `--preserve-logs`
- **THEN** its run directory SHALL no longer exist

### Requirement: Check accepts --preserve-logs to keep its run directory

`taskless check` SHALL accept `--preserve-logs` (alias `-l`), which keeps the run directory
instead of removing it: the snapshot that ran, the assembled configs, the `owner` record, and
the logs. Human output SHALL name the kept directory on stderr. Under `--json`, the output
SHALL carry an additive, optional `runDirectory` field, the directory's path relative to the
project root, present only when the flag is set. A kept directory SHALL hold a `preserve` marker
beside its `owner` record, recording `keepUntil` in unix milliseconds, set to the run's start plus
24 hours. The directory SHALL survive later runs while the current time is before `keepUntil`,
whatever its owner or age, so raising `keepUntil` keeps it longer. A marker that is deleted,
past its `keepUntil`, or unreadable SHALL hold nothing, and the directory SHALL fall to the
ordinary sweep (see "Abandoned run directories are swept").

#### Scenario: A preserved run is named and complete

- **WHEN** a user runs `taskless check --json --preserve-logs`
- **THEN** stdout SHALL include `runDirectory`
- **AND** that directory SHALL hold `engine.log`, `sg.log`, `vale.log`, `runtime.log`, `owner`, `preserve`, and the snapshot

#### Scenario: A preserved run survives the next run

- **WHEN** a `taskless check --preserve-logs` run has ended and another `taskless check` starts
- **THEN** the kept run directory SHALL still exist

#### Scenario: Deleting the marker releases a kept directory

- **WHEN** the `preserve` marker is deleted from a kept run directory whose run has ended
- **THEN** the next run SHALL remove the directory

#### Scenario: A raised keepUntil outlasts the day

- **WHEN** a kept run directory's run started more than 24 hours ago
- **AND** its marker's `keepUntil` is still in the future
- **THEN** the next run SHALL NOT remove it

#### Scenario: An unreadable marker holds nothing

- **WHEN** a kept run directory's `preserve` marker does not parse, or its `keepUntil` is not a number
- **AND** its run has ended
- **THEN** the next run SHALL remove the directory

#### Scenario: A preserved authenticated run holds no credential

- **WHEN** an authenticated `check --preserve-logs` reconciles
- **THEN** no file in the kept run directory SHALL contain the token

### Requirement: Abandoned run directories are swept

At the start of every run, the CLI SHALL remove each directory under `.taskless/.run/` whose
`owner` names a process on this host that is no longer alive, and each directory with no
`owner` record (left by an earlier version). It SHALL NOT remove a directory whose owning
process is alive, one owned by another host, since this host cannot tell whether that process
lives, or one whose `preserve` marker still holds it. Liveness SHALL be the test, not age, with one
backstop: a directory whose run started more than 24 hours ago SHALL be removed whatever its
owner, unless its `preserve` marker still holds it. That covers a dead run's process id recycled
by an unrelated process, and a host that never returns. A run's start time SHALL be read from its
`owner` record, as unix milliseconds, and never from a filesystem timestamp; a well-formed
`owner` record whose start time is not a number SHALL count as past the backstop. An `owner`
record that does not parse SHALL count as absent, since a run writes it just after creating its
directory.

#### Scenario: A killed run's directory is swept

- **WHEN** a run directory's `owner` names a process on this host that has exited
- **THEN** the next run SHALL remove it

#### Scenario: A live run is never swept

- **WHEN** a run directory's owning process is still running, or it is owned by another host
- **AND** its run started less than 24 hours ago
- **THEN** no other run SHALL remove it

#### Scenario: A day-old directory is swept whatever its owner

- **WHEN** a run directory's run started more than 24 hours ago
- **AND** its `preserve` marker, if any, no longer holds it
- **THEN** the next run SHALL remove it, even if its process id names a live process or it is owned by another host

### Requirement: Check reports rule integrity under --json

Under `--json`, `taskless check` SHALL carry an additive, optional `integrity` array with one
entry per rule whose outcome is `unsafe`, `missing`, runtime `unknown`, `unknown` with
`copyOf` (any engine), `unaccounted`, or `duplicate`, each
`{ ruleId, engine?, verdict, files?, revisionId?, copyOf? }`. `files` SHALL list each
differing path with `expected` and `got` as the server returned them; for a copy it SHALL be
the server's `copyOf.files`. `copyOf` SHALL be `{ ruleId, revisionId?, sourceMissing }`, where
`sourceMissing` is whether the source rule was answered `missing`. Static `unknown` rules
without `copyOf` and `run` rules SHALL NOT appear. The field SHALL be omitted when there is
nothing to report.

#### Scenario: An edited rule appears with its differing files

- **WHEN** reconciliation returns `unsafe` for vale rule `no-simply-1a2b3c4d` with `.vale.ini` changed
- **THEN** `integrity` SHALL include `{ ruleId: "no-simply-1a2b3c4d", engine: "vale", verdict: "unsafe", files: [{ path: ".vale.ini", expected, got }] }`

#### Scenario: A clean run omits the field

- **WHEN** every reported rule is `run` or static `unknown` and nothing is `missing`
- **THEN** `check --json` SHALL NOT include `integrity`

#### Scenario: A renamed rule appears as a copy beside its missing source

- **WHEN** reconciliation returns vale rule `bar-2` in `unknown` with `copyOf: { ruleId: "foo-1", revisionId: "r1", files: [{ path: ".vale.ini", expected, got }] }` and returns `foo-1` as `missing` with `revisionId` `r2`
- **THEN** `integrity` SHALL include `{ ruleId: "bar-2", engine: "vale", verdict: "unknown", files: [{ path: ".vale.ini", expected, got }], copyOf: { ruleId: "foo-1", revisionId: "r1", sourceMissing: true } }`
- **AND** SHALL include `{ ruleId: "foo-1", engine: "vale", verdict: "missing", revisionId: "r2" }`

### Requirement: Check names the remedy when rules run unverified

Whenever `taskless check` runs rules without verifying them, because `--local` (or its alias `--anonymous`) is set,
no token is available, no GitHub repository URL resolves, or reconciliation cannot complete,
it SHALL emit exactly one notice that says the rules were not verified, states the cause, and
names what would let verification happen. The notice SHALL be emitted whether or not the
project has runtime rules, with one exception: when `--local` is set and the project has no
runtime rules, `check` SHALL emit no not-verified notice, because the person asked for an
unverified run and nothing they wrote was skipped. It SHALL NOT change the exit code. It SHALL be a single line, cause
and remedy together, so that under `--json` it is one entry in the `notices` array; in human
output it SHALL be written to stderr marked as a notice. `--dangerously-run-scripts` is excluded: it carries its own warning.

The remedy SHALL be specific to the cause:

- `--local`: run `check` without `--local`. The notice SHALL name `--local` even when the run passed `--anonymous`.
- No token: `taskless auth login`, or a `TASKLESS_TOKEN` where `check` runs in CI.
- No repository URL: which of the three problems applies (not a git repository, no `origin`
  remote, or an `origin` that is not GitHub) and the step for that problem.
- A rejected token: re-authenticate with `taskless auth login`, or replace the token.
- `404 organization_not_found`: the same steps `rule create` gives for that code, confirming
  the Taskless GitHub App installation covers the repository and re-authenticating with
  `taskless auth login`.

#### Scenario: Logged out with no runtime rules still says so

- **WHEN** a user runs `taskless check` with no available token in a project with no runtime rules
- **THEN** the CLI SHALL emit one notice that the rules were not verified
- **AND** the notice SHALL name `auth login`
- **AND** the exit code SHALL NOT change because of the notice

#### Scenario: Anonymous names the flag, not authentication

- **WHEN** a user runs `taskless check --local` or `taskless check --anonymous` in a project with runtime rules
- **THEN** the notice SHALL name `--local` as the cause and running without it as the remedy
- **AND** the notice SHALL say how many runtime rules did not run

#### Scenario: Anonymous with no runtime rules prints no notice

- **WHEN** a user runs `taskless check --local` in a project with no runtime rules
- **THEN** the CLI SHALL emit no not-verified notice, in text output or in the `--json` `notices` array
- **AND** SHALL still scan all local static rules with an unchanged exit code

#### Scenario: A missing origin is named as such

- **WHEN** an authenticated `check` runs in a git repository with no `origin` remote
- **THEN** the notice SHALL say the repository has no `origin` remote and how to add one

#### Scenario: Organization not found carries the installation remedy

- **WHEN** reconciliation returns `404 organization_not_found`
- **THEN** the notice SHALL name confirming the Taskless GitHub App installation and re-authenticating with `auth login`

#### Scenario: The notice is a notices entry under --json

- **WHEN** `taskless check --json` runs unverified
- **THEN** the `notices` array SHALL contain the notice
- **AND** `success`, `results`, and `skipped` SHALL keep their existing meaning

### Requirement: Check warns when Taskless is out of date outside CI

When `taskless check` runs outside a CI environment, it SHALL measure whether the Taskless environment is out of date, with the same cli, skill, and rules parts and the same rules that `taskless agent ok` uses, and SHALL do so alongside the scan rather than before it. When one or more parts are out of date, `check` SHALL publish one notice that names each out-of-date part and the command that fixes it. In text output, the notice SHALL print through the same marked-notice path as every other notice. Under `--json`, it SHALL be an entry in the `notices` array.

The measurement SHALL NOT change the exit code, the results, or which rules run. A latest-version lookup that fails or times out SHALL leave the cli part out, silently. In a CI environment, `check` SHALL NOT measure, SHALL NOT contact the registry, and SHALL publish no such notice. When `NO_UPDATE_NOTIFIER` is set to a non-empty value, `check` SHALL NOT measure, SHALL NOT contact the registry, and SHALL publish no such notice. The notice SHALL be a single line, numbering its steps inline, so that each `--json` `notices` element is one line.

#### Scenario: Out-of-date environment adds a notice locally

- **WHEN** `taskless check` runs outside CI in a project whose environment is out of date
- **THEN** its output SHALL carry one notice naming the out-of-date parts and their fixing commands
- **AND** the exit code SHALL be the one the scan alone would produce

#### Scenario: The notice is in the JSON envelope

- **WHEN** `taskless check --json` runs outside CI in a project whose environment is out of date
- **THEN** the `notices` array SHALL contain the out-of-date notice
- **AND** stdout SHALL remain a single JSON envelope

#### Scenario: The notice is one line

- **WHEN** `taskless check --json` reports several out-of-date parts
- **THEN** the out-of-date notice SHALL be one element containing no line break

#### Scenario: Up-to-date environment adds nothing

- **WHEN** `taskless check` runs outside CI in a project whose environment is up to date
- **THEN** it SHALL publish no out-of-date notice

#### Scenario: CI is not measured

- **WHEN** `taskless check` runs in a CI environment, or with `NO_UPDATE_NOTIFIER` set
- **THEN** it SHALL NOT contact the registry
- **AND** SHALL publish no out-of-date notice

#### Scenario: A failed lookup does not affect the run

- **WHEN** `taskless check` runs outside CI and the latest-version lookup fails or times out
- **THEN** the run SHALL complete with the results and exit code the scan alone would produce

### Requirement: Check subcommand prints one JSON envelope when --json is set

When the `--json` flag is set, the CLI SHALL write one JSON object to stdout: `{ success, results, summary }`, plus the optional `skipped`, `failures`, `notices`, `entitlement`, `integrity` and `runDirectory` keys. `results` SHALL hold every finding, each parsing against the published `findingSchema`. `summary` SHALL be present on every run. `results` SHALL be present on every run except one given `--summary`.

#### Scenario: JSON output carries every finding

- **WHEN** the `--json` flag is set and the scanner produces results
- **THEN** stdout SHALL be a single JSON object whose `results` array holds one entry per finding
- **AND** its `summary` SHALL count the same findings

#### Scenario: JSON output with no issues

- **WHEN** the `--json` flag is set and the scanner produces zero results
- **THEN** `results` SHALL be an empty array
- **AND** `summary.total` SHALL be 0 and `summary.rules` SHALL be empty

### Requirement: Check reports finding counts per rule

`check --json` SHALL carry a `summary` with the total number of findings, the number of distinct files they are in, the counts by severity, and a `rules` array. Every severity SHALL be present in a count, zero included. `rules` SHALL hold one entry per rule with at least one finding, keyed by `engine` and `ruleId`, carrying that rule's total, distinct files and counts by severity, ordered by total descending and then by `ruleId`. Two engines holding the same rule id SHALL be two entries. A rule with no findings SHALL NOT be listed, because a finding list cannot tell a rule that found nothing from one that did not run.

#### Scenario: Summary counts per rule

- **WHEN** `check --json` runs and one error rule and one warning rule each match once in the same file
- **THEN** `summary` SHALL report a total of 2 across 1 file, with 1 error and 1 warning
- **AND** `summary.rules` SHALL hold one entry for each rule, each with a total of 1

#### Scenario: Summary on a project with no rules

- **WHEN** `check --json` runs in a project with no rules configured
- **THEN** `summary` SHALL be present with a total of 0 and an empty `rules`

### Requirement: Check --summary reports counts without findings

`check --summary` SHALL report the run's counts in place of its findings. Under `--json` it SHALL omit `results` and keep every other key, `summary` included. Without `--json` it SHALL print one line per rule that fired, with its counts by severity and its distinct files, then a total line. The exit code SHALL be the same as without `--summary`.

#### Scenario: JSON summary only

- **WHEN** `check --json --summary` runs and a rule of error severity matches
- **THEN** stdout SHALL be a JSON object with `success` and `summary` and no `results`
- **AND** the process SHALL exit with code 1

#### Scenario: Text summary

- **WHEN** `check --summary` runs without `--json` and one error rule and one warning rule each match once
- **THEN** stdout SHALL include a line per rule naming its engine, its id, its counts and its files
- **AND** stdout SHALL include `2 issues (1 error, 1 warning) from 2 rules across 1 file`
- **AND** stdout SHALL NOT include the matched code

### Requirement: Check and verify share one finding schema

A finding in `check --json`'s `results` and a finding in `verify --json`'s `rules[].findings` SHALL both parse against the one `findingSchema` published from `@taskless/cli/schemas`. `verify`'s findings SHALL extend it with `bucket` and SHALL NOT redeclare its fields.

#### Scenario: A finding from each command parses against one schema

- **WHEN** `check --json` and `verify --json` run against a project whose rule fires in both the code and the rule's `fail/` fixture
- **THEN** a finding from each SHALL parse against the published `findingSchema`

### Requirement: Check scopes a run to the files a unified diff changes

`check --diff` SHALL read a unified diff from stdin, and `check --diff=<file>` SHALL read one from the named file. The flag SHALL take a value only from the `=` form: the token after a bare `--diff` SHALL NOT be read as its value. The CLI SHALL derive the run's paths from the diff's file headers and SHALL NOT invoke a version-control tool to do so.

Each file the diff adds, modifies, renames, or copies SHALL contribute its new-side path, taken from the `+++` header with its first path component removed, or from the `diff --git` header when the file has no `+++` header (a binary, mode-only, or pure-rename change). A file the diff deletes (`+++ /dev/null`) SHALL contribute no path. C-quoted paths SHALL be unquoted before use.

The derived paths SHALL then be handled as positional paths are: a path that does not exist is skipped and named in a notice, and a path outside the project is refused with `INVALID_INPUT`.

Every derived file SHALL be checked in full. The CLI SHALL report every finding in a checked file whether or not the diff changed the finding's line, unless `--changes-only` is set.

#### Scenario: Piped diff scopes the check

- **WHEN** a user runs `git diff --staged | taskless check --diff`
- **AND** the diff modifies `src/a.ts` and adds `src/b.ts`
- **THEN** the check SHALL run over `src/a.ts` and `src/b.ts` only

#### Scenario: A finding on an unchanged line of a changed file is reported

- **WHEN** a diff changes line 3 of `src/a.ts`
- **AND** a rule matches line 900 of `src/a.ts`, which the diff did not change
- **THEN** the finding on line 900 SHALL be reported
- **AND** SHALL count toward the exit code as any finding does

#### Scenario: Deleted files contribute nothing

- **WHEN** the diff deletes `src/old.ts` and modifies `src/a.ts`
- **THEN** the check SHALL run over `src/a.ts` only
- **AND** SHALL NOT name `src/old.ts` as a skipped path

#### Scenario: A rename checks the new path

- **WHEN** the diff renames `src/old.ts` to `src/new.ts`
- **THEN** the check SHALL run over `src/new.ts`

#### Scenario: The diff is read from a file

- **WHEN** a user runs `taskless check --diff=change.patch`
- **THEN** the check SHALL be scoped to the files `change.patch` changes
- **AND** `change.patch` SHALL NOT itself be treated as a path to check

#### Scenario: Prefixes other than a/ and b/ are stripped the same way

- **WHEN** the diff's headers read `--- i/src/a.ts` and `+++ w/src/a.ts`
- **THEN** the check SHALL run over `src/a.ts`

### Requirement: A diff-scoped check excludes Taskless and VCS directories

Paths a diff contributes that lie under a `.taskless/` or `.git/` directory, at any depth, SHALL NOT be checked. The CLI SHALL name the excluded paths in one notice. This exclusion SHALL apply only to paths derived from a diff; a positional path the caller names SHALL be checked as named, as before.

When no path survives the exclusions and existence filtering, the CLI SHALL exit 0 with no findings and with the notices that explain why.

#### Scenario: A diff that adds a rule checks none of the rule's files

- **WHEN** a diff adds `.taskless/rules/sg/no-eval/rule.yml` and `.taskless/rules/sg/no-eval/tests/fail/case/handler.ts`
- **AND** `handler.ts` contains code the rule matches
- **THEN** `taskless check --diff` SHALL exit 0 with no findings
- **AND** a notice SHALL name the two excluded paths

#### Scenario: Positional paths keep their meaning

- **WHEN** a user runs `taskless check .taskless/rules/sg/no-eval`
- **THEN** the named directory SHALL be checked as it is today

#### Scenario: A nested Taskless directory is excluded

- **WHEN** a diff changes `packages/app/.taskless/rules/vale/x/tests/fail/c/README.md` and `packages/app/src/a.ts`
- **THEN** only `packages/app/src/a.ts` SHALL be checked

### Requirement: Check refuses diff input that cannot describe a change

The CLI SHALL distinguish a diff that changes nothing from input that is not a diff:

- Input that is empty or only whitespace SHALL exit 0 with no findings and a notice saying the diff changed no files.
- Input that is not empty and contains no file header SHALL be refused with `INVALID_INPUT`, and nothing SHALL be checked.
- `--diff` while stdin is a terminal SHALL be refused with `INVALID_INPUT` naming the piped form, rather than waiting for input.
- `--diff`, in either form, together with positional paths SHALL be refused with `INVALID_INPUT`.
- `--diff=<file>` naming a file that cannot be read SHALL be refused with `INVALID_INPUT`.

Each refusal SHALL use the standard error envelope under `--json` and exit 1.

#### Scenario: Nothing staged

- **WHEN** a user runs `git diff --staged | taskless check --diff` with nothing staged
- **THEN** the CLI SHALL exit 0
- **AND** SHALL NOT scan the whole project

#### Scenario: Output that is not a unified diff

- **WHEN** a user pipes the output of a structural diff tool that prints no `diff --git`, `---`, or `+++` headers into `taskless check --diff`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`
- **AND** SHALL NOT report the run as clean

#### Scenario: Interactive stdin

- **WHEN** a user runs `taskless check --diff` in a terminal with nothing piped
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` without reading stdin

#### Scenario: Diff and positional paths together

- **WHEN** a user runs `git diff | taskless check --diff src/a.ts`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`

#### Scenario: The token after a bare --diff is a path, not a diff file

- **WHEN** a user runs `taskless check --diff change.patch` with a diff piped on stdin
- **THEN** `change.patch` SHALL be read as a positional path, not as the diff
- **AND** the CLI SHALL exit 1 with `INVALID_INPUT` because a diff and positional paths were given together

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

### Requirement: Check --changes-only reports only findings on changed lines

`check` SHALL accept `--changes-only` together with `--diff`. Each changed file SHALL still be scanned in full. The CLI SHALL then report only findings that overlap a new-side line the diff added or modified, and the exit code, `success`, `results`, `summary`, and human output SHALL follow the reported findings. Failures other than findings SHALL affect the exit code as they do without the flag.

A finding that spans several lines SHALL be reported when any of them changed. A finding about a whole file rather than a line SHALL be reported when any line of that file was added or modified. A finding that says a rule or a file could not be checked SHALL always be reported.

When findings are left out, the CLI SHALL give their number in a notice, and human output with nothing to report SHALL say that it covers changed lines only.

`--changes-only` without `--diff`, and `--changes-only` with a combined diff (`@@@` hunks), SHALL be refused with `INVALID_INPUT`, and nothing SHALL be checked.

#### Scenario: A one-line edit in a file with existing findings

- **WHEN** a diff changes line 3 of `src/a.ts`, and rules match lines 3 and 900
- **AND** a user pipes it into `taskless check --diff --changes-only`
- **THEN** only the finding on line 3 SHALL be reported
- **AND** a notice SHALL say that 1 finding was left out

#### Scenario: Only existing errors remain

- **WHEN** every error in the changed files is on a line the diff did not change
- **THEN** the CLI SHALL exit 0 and `summary.total` SHALL be 0
- **AND** a notice SHALL give the number of findings left out

#### Scenario: A finding over several lines

- **WHEN** a finding spans lines 10 to 14 and the diff changes line 13 only
- **THEN** the finding SHALL be reported

#### Scenario: A runtime rule that crashed

- **WHEN** a runtime rule fails to run during `check --diff --changes-only`
- **THEN** its failure SHALL be reported and the CLI SHALL exit 1

#### Scenario: No diff

- **WHEN** a user runs `taskless check --changes-only`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` and check nothing

#### Scenario: A merge's combined diff

- **WHEN** a combined diff is piped into `taskless check --diff --changes-only`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` rather than report the run as clean

### Requirement: Check counts what a newer CLI breaks

When the out-of-date notice names the cli part and a usable digest was read, on the same terms as `taskless agent ok`, the notice SHALL carry one more sentence. It SHALL say how many breaking changes are listed since the running version, and that `<invocation> agent ok` says what changed. With none, it SHALL say that no breaking changes are listed. The sentence SHALL come before the fixing command, so the command stays last in its step, and the notice SHALL remain a single line. It SHALL NOT contain any text from the digest. With no usable digest, the notice SHALL be unchanged.

#### Scenario: Breaking changes are counted

- **WHEN** `taskless check` runs outside CI and a newer CLI lists two breaking changes
- **THEN** the notice SHALL say that 2 breaking changes are listed since the running version
- **AND** SHALL name `<invocation> agent ok`
- **AND** SHALL contain no line break

#### Scenario: No digest leaves the notice alone

- **WHEN** `taskless check` runs outside CI, a newer CLI is published, and its digest cannot be read
- **THEN** the notice SHALL be the one published without a digest

### Requirement: Check suppresses a finding named by a taskless-ignore comment

`taskless check` SHALL remove a finding covered by a `taskless-ignore: <rule-id>` or `taskless-ignore-file: <rule-id>` comment that names the finding's rule, whichever engine produced it. The directive SHALL be the first text of the comment. It SHALL accept several ids separated by commas, and a reason after `--`. A directive with no id SHALL suppress nothing.

A `taskless-ignore` comment SHALL cover the line it is on when that line holds other text. Otherwise it SHALL cover its own lines, the lines directly below it that hold only comments, and the first line of code after them. A blank line SHALL end what it covers, except the one a format requires after a comment. A JSX expression holding only the comment SHALL count as the comment alone. A `taskless-ignore-file` comment SHALL cover every finding of the named rules in its file, wherever it sits. A finding SHALL be matched by the line it starts on.

Suppression SHALL apply after the engines run and before `--changes-only` narrows the findings. The exit code, `results` and `summary` SHALL follow the findings that remain, and an engine failure SHALL still fail the run. `verify` SHALL NOT apply it.

#### Scenario: One comment for every engine

- **WHEN** an ast-grep, a Vale and a runtime rule each report a finding on a line directly below a `taskless-ignore` comment naming that rule
- **THEN** `check` SHALL report none of the three findings and SHALL exit 0

#### Scenario: The same line

- **WHEN** a Markdown list item ends with `<!-- taskless-ignore: no-hedging -->` and `no-hedging` reports a finding on that line
- **THEN** the finding SHALL be suppressed

#### Scenario: Another tool's directive in between

- **WHEN** `// taskless-ignore: no-eval` is followed by `// @ts-expect-error` and then a line `no-eval` reports
- **THEN** the finding SHALL be suppressed

#### Scenario: Prose in a code comment

- **WHEN** `// taskless-ignore: no-filler` is directly above a comment whose prose the Vale rule `no-filler` reports
- **THEN** the finding SHALL be suppressed

#### Scenario: A JSX comment on the line above

- **WHEN** `{/* taskless-ignore: no-b */}` is alone on the line above an element `no-b` reports
- **THEN** the finding SHALL be suppressed

#### Scenario: A blank line in between

- **WHEN** a blank line separates the comment from the line of the finding
- **THEN** the finding SHALL be reported

#### Scenario: A different rule

- **WHEN** the comment names a rule other than the one that reported the finding
- **THEN** the finding SHALL be reported

#### Scenario: No rule id

- **WHEN** a comment holds `taskless-ignore` with no rule id
- **THEN** it SHALL suppress nothing

#### Scenario: The whole file

- **WHEN** a file holds `taskless-ignore-file: no-eval` below a license header
- **THEN** no `no-eval` finding in that file SHALL be reported, and findings of other rules SHALL be

#### Scenario: Text that is not a comment

- **WHEN** a string literal, or a fenced code block in Markdown, contains `taskless-ignore: no-eval`
- **THEN** it SHALL suppress nothing and SHALL NOT be reported as unused

#### Scenario: Native directives still work

- **WHEN** a finding is covered by `ast-grep-ignore` or by a Vale `= NO` / `= YES` pair
- **THEN** it SHALL be suppressed as before

### Requirement: An ignore comment filters runtime findings without changing the check

For a runtime rule, a `taskless-ignore` or `taskless-ignore-file` comment SHALL apply to the findings `check.ts` returns, by the `file` and `line` each names, and SHALL NOT change the matches `check.ts` receives. It SHALL be read from the file the finding names, whether or not that file was in the paths or the diff given to `check`. The comment SHALL name the rule's id, not the id of one of its capture rules. It SHALL apply the same to an issued rule and a local one.

#### Scenario: The finding is in another file

- **WHEN** a runtime rule matches `src/config.ts`, reports a finding on a line of `.env`, and the line above it in `.env` is `# taskless-ignore: <rule-id>`
- **THEN** the finding SHALL be suppressed

#### Scenario: The check still sees everything

- **WHEN** a comment suppresses one of two findings a runtime rule returns
- **THEN** `check.ts` SHALL have received the same matches as without the comment
- **AND** the other finding SHALL be reported

#### Scenario: An issued rule

- **WHEN** an authenticated run suppresses a finding of a runtime rule the organization issued
- **THEN** the rule SHALL keep its verdict, and the exit code SHALL be 0 when nothing else fails the run

### Requirement: Check never suppresses a check that did not happen

A finding that says a rule or a file could not be checked SHALL be reported whatever comments the file holds. A finding about a whole file rather than a line SHALL be suppressed only by `taskless-ignore-file`.

#### Scenario: A runtime rule that crashed

- **WHEN** a runtime rule's `check.ts` throws and holds a `taskless-ignore-file` comment naming that rule
- **THEN** the failure SHALL be reported and the exit code SHALL be 1

### Requirement: Check shows what was suppressed

When at least one finding was suppressed by a `taskless-ignore` or `taskless-ignore-file` comment, `check` SHALL print a notice with the number suppressed. Under `--json` it SHALL include `suppressed`, one entry for each with `source`, `ruleId`, `file`, the one-based `line` unless the finding is about the whole file, and the `reason` when one was given. `--summary` SHALL omit `suppressed` and keep the notice. Under `--changes-only` both SHALL cover only the suppressed findings it would have reported.

#### Scenario: Suppressed findings are listed

- **WHEN** `check --json` suppresses one finding whose comment gives a reason
- **THEN** `suppressed` SHALL hold one entry carrying that reason, and `notices` SHALL give the count

### Requirement: The run report counts ignored findings

When an authenticated `check` suppressed at least one finding by a `taskless-ignore` or `taskless-ignore-file` comment, its run report SHALL carry `suppressed` with the `total` and one entry per rule id with `ruleId`, `total` and `engine`. An id that rules of two engines share SHALL be one entry without `engine`. `total` SHALL equal the sum of the entries. The report's `summary` SHALL still equal the printed `summary` and SHALL NOT include them. The report SHALL NOT carry a suppressed finding's path, line or reason.

The CLI SHALL omit `suppressed` when nothing was suppressed, and when it is past what the service accepts: more than 2000 rules, or a rule id that is empty or longer than 255 characters. The rest of the report SHALL still be sent.

#### Scenario: An ignored finding is counted apart

- **WHEN** an authenticated run reports one finding and suppresses two of the rule `no-eval`
- **THEN** the run report's `summary.total` SHALL be 1
- **AND** `suppressed` SHALL give `no-eval` a total of 2

#### Scenario: Two engines share an id

- **WHEN** an authenticated run suppresses a finding of an ast-grep rule and of a Vale rule with the same id
- **THEN** `suppressed` SHALL hold one entry for that id, with a total of 2 and no `engine`

#### Scenario: Nothing was ignored

- **WHEN** an authenticated run suppresses no finding
- **THEN** the run report SHALL NOT carry `suppressed`

#### Scenario: The count does not fit

- **WHEN** an authenticated run suppresses findings of more than 2000 rules
- **THEN** the run report SHALL be sent without `suppressed`

### Requirement: Check reports an ignore comment that does nothing

`check` SHALL report a `taskless-ignore` or `taskless-ignore-file` comment as a finding with `ruleId` `unused-suppression`, `source` `taskless` and severity `hint` when an id in it suppressed nothing, when an id names no rule in the project, or when it has no id. The message SHALL say which, and SHALL name the id. An id whose rule did not run in this run SHALL NOT be reported as unused, nor SHALL a runtime rule's id when the run covers only part of the project, since such a rule can report in a file other than the one it matched. A comment recognized without a parser SHALL NOT be reported. `taskless report` SHALL leave these hints out of its counts.

#### Scenario: A stale comment

- **WHEN** a comment names `no-eval`, `no-eval` ran, and the line it covers has no `no-eval` finding
- **THEN** a hint SHALL be reported on the comment and the exit code SHALL be unaffected

#### Scenario: A rule that did not run

- **WHEN** a comment names a runtime rule and the run is logged out, so the rule was skipped
- **THEN** the comment SHALL NOT be reported

#### Scenario: A runtime rule in a scoped run

- **WHEN** a comment names a runtime rule and `check` was given paths or a diff
- **THEN** the comment SHALL NOT be reported

#### Scenario: A misspelled id

- **WHEN** a comment names an id that no rule in the project has
- **THEN** the hint SHALL say that no rule has that id

### Requirement: Check suppresses findings between a start and an end comment

`taskless check` SHALL remove a finding of a rule, whichever engine produced it, that starts on a line between a `taskless-ignore-start: <rule-id>` comment and the `taskless-ignore-end: <rule-id>` comment that closes it. Both SHALL be recognized as a `taskless-ignore` comment is, and SHALL accept several ids separated by commas. A reason after `--` on the start SHALL be the reason of the findings it suppresses.

Regions SHALL be tracked for each rule id on its own, within one file. An end SHALL close only the ids it names, and for each the nearest start above it. A start followed by another start for the same id before an end SHALL have no end. A start with no end SHALL suppress nothing.

The lines of a comment SHALL be in the region when nothing else is on them. A line a comment shares with other text SHALL NOT be. A JSX expression holding only the comment SHALL count as the comment alone.

A region SHALL NOT suppress a finding about a whole file, nor one that says a rule or a file could not be checked. Suppressed findings SHALL be counted and listed as those of a `taskless-ignore` comment are, in the notice, in `suppressed` and in the run report, and SHALL affect the exit code the same way.

#### Scenario: One pair for every engine

- **WHEN** an ast-grep, a Vale and a runtime rule each report a finding between a start and an end that name all three rules
- **THEN** `check` SHALL report none of the three, SHALL exit 0, and SHALL list the three in `suppressed` under `--json`

#### Scenario: Regions that overlap

- **WHEN** a region for `no-eval` starts, a region for `no-b` starts inside it, and the `no-eval` region ends first
- **THEN** `no-b` findings SHALL stay suppressed until the end that names `no-b`
- **AND** `no-eval` findings after the end that names `no-eval` SHALL be reported

#### Scenario: A missing end

- **WHEN** a file has a `taskless-ignore-start: no-eval` comment and no end for `no-eval` below it
- **THEN** every `no-eval` finding below it SHALL be reported

#### Scenario: A second start before the end

- **WHEN** a start, a second start and an end for the same id follow each other
- **THEN** only findings between the second start and the end SHALL be suppressed

#### Scenario: Code on the comment's line

- **WHEN** a line holds code and then a start comment, or an end comment and then code
- **THEN** a finding on that line SHALL be reported

#### Scenario: A list or a table in Markdown

- **WHEN** a start and an end are on lines of their own around a table, or each indented to the text of a list item
- **THEN** the findings between them SHALL be suppressed

#### Scenario: Elements in JSX

- **WHEN** `{/* taskless-ignore-start: no-b */}` and `{/* taskless-ignore-end: no-b */}` are each alone on a line around elements `no-b` reports
- **THEN** those findings SHALL be suppressed

### Requirement: Check reports a region comment that does nothing

`check` SHALL report as a finding with `ruleId` `unused-suppression`, `source` `taskless` and severity `hint`:

- a start with no end, and an end with no start, for an id a rule in the project has. The message SHALL say which half is missing. It SHALL be reported whether or not the rule ran, and whether or not a parser recognized the comment.
- a pair that suppressed nothing, once, on its start, under the conditions in which an unused `taskless-ignore` comment is reported.
- an id that no rule in the project has, and a start or an end with no id, when a parser recognized the comment. For a pair, an unknown id SHALL be reported only on its start.

`taskless report` SHALL leave these hints out of its counts.

#### Scenario: The end is missing

- **WHEN** a start names `no-eval` and no end for `no-eval` follows it
- **THEN** a hint on the start SHALL say that the end is missing, and SHALL NOT itself fail the run

#### Scenario: The start is missing

- **WHEN** an end names `no-eval` and no region for `no-eval` is open above it
- **THEN** a hint on the end SHALL say that no start is open

#### Scenario: A second start

- **WHEN** a second start for `no-eval` comes before the end of the first
- **THEN** a hint on the first start SHALL name the line of the second

#### Scenario: A pair with nothing to ignore

- **WHEN** a pair names `no-eval`, `no-eval` ran, and it has no finding between them
- **THEN** one hint SHALL be reported, on the start

#### Scenario: A pair whose rule did not run

- **WHEN** a complete pair names a rule that did not run
- **THEN** neither comment SHALL be reported
