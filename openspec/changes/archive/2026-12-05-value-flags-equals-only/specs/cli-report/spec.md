## MODIFIED Requirements

### Requirement: Report subcommand exists with a draft mode, a publish mode, and delete

The CLI SHALL provide a `taskless report` subcommand accepting the standard `--dir` working-directory flag. Invoked with no mode flag it SHALL print a draft. Invoked with `--from=<path>` it SHALL publish. `taskless report --delete=<record>` SHALL delete a previously published report. `--from` and `--delete` SHALL be mutually exclusive; supplying both SHALL exit non-zero with `INVALID_INPUT`. The subcommand SHALL require no authentication in any mode, and SHALL bootstrap `.taskless/` before reading or writing under it.

The subcommand SHALL NOT migrate `.taskless/`. In every mode, before bootstrapping, it SHALL refuse a scaffold whose schema version is below the latest migration with `SCAFFOLD_MIGRATION_REQUIRED`, and one whose version is above it with `SCAFFOLD_VERSION_MISMATCH`, exiting non-zero and reporting the code as it reports any other error: on stderr, or as the `{ ok: false, code, message }` envelope under `--json`. Migrations move and delete tracked files, and `taskless init` is the command that runs them. A `.taskless/` that is absent SHALL still be created, since creating a fresh directory rewrites nothing.

#### Scenario: Report is registered

- **WHEN** a user runs `taskless --help`
- **THEN** `report` SHALL appear in the list of subcommands

#### Scenario: Report works logged out

- **WHEN** a user who has never logged in runs `taskless report` or `taskless report --from=<path>`
- **THEN** the command SHALL NOT prompt for or require authentication

#### Scenario: Report refuses a scaffold that is behind the CLI

- **WHEN** `.taskless/taskless.json` records a schema version below the latest migration and a user runs `taskless report`, `taskless report --from=<path>`, or `taskless report --delete=<record>`
- **THEN** the command SHALL exit non-zero with `SCAFFOLD_MIGRATION_REQUIRED`, naming `taskless init`
- **AND** SHALL NOT print a draft, publish, or delete anything
- **AND** SHALL leave every file under `.taskless/` as it was

#### Scenario: Report --json carries the refusal code

- **WHEN** `.taskless/` is behind the CLI and a user runs `taskless report --json`
- **THEN** stdout SHALL be exactly the envelope `{ ok: false, code: "SCAFFOLD_MIGRATION_REQUIRED", message }`

### Requirement: The agent supplies session facts, not a report

`taskless report --from=<path>` SHALL read a facts file, not a ReportV1. The facts file SHALL carry only what the agent knows from its session: the history counts and the window they were mined over, per-rule titles, an `explain` for every rule (the agent's take, in one or two sentences, on why the rule is worth holding in this codebase), and `surfaced` counts (the merged pull requests in the window whose review raised the rule's pattern, and the review comments that asked for it), optionally per-rule `sources` (the kinds of source the rule came from) and `evidence` (a count of explicit call-outs per kind), rules authored into an existing linter (`legacy` tier), runtime-shaped candidates the agent did not author (`cloud` tier) each with `estimatedViolations`, the agent's estimate of how many instances of the candidate's pattern are in the code today, the agent's own redaction counts, and the fixtures it elects to withhold. The facts file SHALL NOT accept any value input: no token, call, price, time, or rate estimate. The CLI SHALL merge the facts with what it establishes itself, and SHALL treat its own values as authoritative for every field it can establish.

Every published rule SHALL carry a `state`. Rules under `.taskless/rules/` and `legacy` rules SHALL be `written`; `cloud` candidates from the facts file SHALL be `candidate`.

The facts file SHALL be validated against a published facts schema before anything else happens. The `report` recipe SHALL embed that schema.

Every rule in the facts, in `rules`, `legacy`, or `cloud`, MAY carry `sources` and `evidence` in the shape ReportV1 gives them, and the CLI SHALL take their kinds from the vendored ReportV1 schema rather than from a list of its own. The CLI SHALL carry each rule's `sources` and `evidence` to the published rule unchanged, and SHALL add neither field to a rule whose facts omit it. Before any network call, the CLI SHALL refuse under `REPORT_INVALID`, naming the rule and the field, facts in which: `sources` is given on some rules but not all; a rule lists a kind twice; a rule lists `reviews` without `surfaced.reviewComments` above zero; a rule lists `commits`, `issues`, `docs`, or `tests` without an `evidence` count for that kind; or a rule carries an `evidence` count for a kind its `sources` does not list, or `evidence` without `sources`. A rule MAY list `agent-files` or `conventions` without a count, and MAY carry `surfaced` without listing `reviews`.

#### Scenario: Facts cannot set what the CLI knows

- **WHEN** the facts file gives a rule under `.taskless/rules/` an engine, a language, a test status, or a state
- **THEN** the command SHALL refuse the field as unknown under `REPORT_INVALID`
- **AND** a report that publishes SHALL carry the engine, language, test status, and state the CLI established

#### Scenario: Malformed facts are refused before any other work

- **WHEN** the facts file is not valid JSON or fails the facts schema
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID` naming each failing field
- **AND** SHALL NOT perform any network call

#### Scenario: Cloud candidates are carried as cloud tier

- **WHEN** the facts file lists a runtime-shaped candidate
- **THEN** the published report SHALL include it with `tier: "cloud"`, `engine: "runtime"`, and `state: "candidate"`
- **AND** its tests status SHALL be `not-run`
- **AND** it SHALL carry the agent's `estimatedViolations`

#### Scenario: A candidate without an estimate is refused

- **WHEN** the facts file lists a `cloud` candidate with no `estimatedViolations`
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID`

#### Scenario: Every rule carries the agent's explanation

- **WHEN** the facts give a local rule, a `legacy` rule, and a `cloud` candidate each an `explain`
- **THEN** the published report SHALL carry each one's `explain` on that rule

#### Scenario: A rule without an explanation is refused

- **WHEN** the facts give any rule, in `rules`, `legacy`, or `cloud`, no `explain`, or one that is blank or longer than 1000 characters
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID`

#### Scenario: Value inputs are not accepted

- **WHEN** the facts file includes `estimates`, `contextTokens`, `callsPerCatch`, or `complexity`
- **THEN** the command SHALL refuse the field as unknown under `REPORT_INVALID`

#### Scenario: Fix counts are not accepted

- **WHEN** the facts file gives a rule `fixed`, `fixedBasis`, or `origin`
- **THEN** the command SHALL refuse the field as unknown under `REPORT_INVALID`

#### Scenario: Sources and evidence are carried to the report

- **WHEN** the facts give a local rule `sources: ["commits", "docs"]` and `evidence: { "commits": 4, "docs": 1 }`
- **THEN** the published rule SHALL carry exactly that `sources` and that `evidence`

#### Scenario: Facts without sources publish as before

- **WHEN** no rule in the facts carries `sources` or `evidence`
- **THEN** no published rule SHALL carry `sources` or `evidence`
- **AND** the payload SHALL otherwise be the one the same facts produced before this change

#### Scenario: Sources must be given on every rule or on none

- **WHEN** the facts give one rule `sources` and another rule none
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID`
- **AND** SHALL NOT perform any network call

#### Scenario: A counted kind needs its count

- **WHEN** a rule lists `commits` in `sources` and carries no `evidence.commits`
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID` naming that rule and `evidence.commits`

#### Scenario: A count needs its kind

- **WHEN** a rule carries `evidence.tests` and its `sources` does not list `tests`
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID` naming that rule and `evidence.tests`

#### Scenario: Reviews need a review comment

- **WHEN** a rule lists `reviews` and its `surfaced.reviewComments` is 0
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID` naming that rule

#### Scenario: Original kinds may be listed without a count

- **WHEN** a rule lists `agent-files` and `conventions` and carries no `evidence`
- **THEN** the command SHALL NOT refuse it for that

### Requirement: A published report is recorded and summarized

On a 201 response the CLI SHALL write `.taskless/reports/<YYYY-MM-DD_HHMMSS>.json` (UTC) holding the report URL, the delete credential exactly as the service returned it, and the expiry. When a record by that name already exists, the CLI SHALL instead write `<YYYY-MM-DD_HHMMSS>_<n>.json`, with the smallest `n` from 2 upward that is free, and SHALL NOT overwrite any existing record. When the record cannot be written at all, the report is live and the record was its only copy of the delete credential, so the CLI SHALL exit non-zero with `REPORT_RECORD_FAILED`, with a message stating that the report is live and giving its URL and its delete credential; with `--json` the error envelope SHALL also carry them as `url` and `deleteUrl`, with the expiry as `expiresAt`. Otherwise it SHALL then print a brief summary rendered from a CLI template: one line per rule giving its title and tier, followed by the rule's evidence counts by kind; when the report carries `findings`, a line stating how many problems the rules found in how many files in the code today; a line stating how many review comments across how many pull requests raised the rules' patterns over the window; the report URL; the expiry; and one sentence stating the report can be deleted after review. A rule's evidence counts SHALL name each kind separately: `"review comment"` / `"review comments"` from `surfaced.reviewComments`, `"fix-up commit"` / `"fix-up commits"` from `evidence.commits`, `"issue"` / `"issues"` from `evidence.issues`, `"agent file"` / `"agent files"` from `evidence["agent-files"]`, `"convention"` / `"conventions"` from `evidence.conventions`, `"doc"` / `"docs"` from `evidence.docs`, and `"test"` / `"tests"` from `evidence.tests`. Each kind SHALL be shown only when above zero, ordered largest count first, with `reviews`-group kinds (`reviews`, `commits`, `issues`) before `conventions`-group kinds (`agent-files`, `conventions`, `docs`, `tests`) on a tie and schema order preserved within each group; a rule with no non-zero evidence counts shows its title and tier alone. The summary SHALL NOT present a monthly rate. With `--json` it SHALL instead print a JSON object carrying the URL, the expiry, the record's path, and the rendered summary. When the record is written, the delete credential SHALL NOT appear on stdout in either form.

#### Scenario: The record is written

- **WHEN** a publish succeeds
- **THEN** exactly one new file SHALL exist under `.taskless/reports/` holding the URL, the delete credential, and the expiry

#### Scenario: A taken record name moves to a suffix

- **WHEN** a publish succeeds and `.taskless/reports/2026-10-13_142200.json` already exists for the same second
- **THEN** the record SHALL be written as `2026-10-13_142200_2.json`
- **AND** the existing record SHALL be unchanged
- **AND** `taskless report --delete=2026-10-13_142200_2.json` SHALL accept it

#### Scenario: A record that cannot be written keeps the credential

- **WHEN** a publish succeeds and `.taskless/reports/` cannot be written
- **THEN** the command SHALL exit non-zero with `REPORT_RECORD_FAILED`
- **AND** its output SHALL contain the report URL and the delete credential, with or without `--json`

#### Scenario: The summary names the link and the way back

- **WHEN** a publish succeeds without `--json`
- **THEN** stdout SHALL list each published rule's title and tier
- **AND** SHALL print the report URL
- **AND** SHALL state that the report can be deleted after review

#### Scenario: The summary leads with what the rules found

- **WHEN** a publish succeeds and the report carries `findings` of 342 violations in 118 files
- **THEN** the summary SHALL state that the rules found 342 problems in 118 files in the code today

#### Scenario: The summary omits findings it does not have

- **WHEN** a publish succeeds and the report carries no `findings`
- **THEN** the summary SHALL NOT state a count of problems found

#### Scenario: The summary gives each rule its evidence totals

- **WHEN** a publish succeeds and a rule carries `surfaced.reviewComments` of 2, `evidence.commits` of 4, and `evidence.docs` of 1
- **THEN** that rule's line SHALL state "4 fix-up commits, 2 review comments, 1 doc"

#### Scenario: Conventions lead when they are larger

- **WHEN** a publish succeeds and a rule carries no `surfaced` and `evidence` of `{ "agent-files": 2, "tests": 3 }`
- **THEN** that rule's line SHALL state "3 tests, 2 agent files" and no review comment count

#### Scenario: Commits-only evidence does not mention reviews

- **WHEN** a publish succeeds and a rule carries no `surfaced` and `evidence` of `{ "commits": 3 }`
- **THEN** that rule's line SHALL state "3 fix-up commits" and SHALL NOT contain "reviews"

#### Scenario: A rule without evidence shows no totals

- **WHEN** a publish succeeds and a rule carries no `evidence` and no review comments
- **THEN** that rule's line SHALL give its title and tier and no totals

#### Scenario: The delete credential stays on disk

- **WHEN** a publish succeeds and its record is written, with or without `--json`
- **THEN** stdout SHALL NOT contain the delete credential

### Requirement: A published report can be deleted from its record

`taskless report --delete=<record>` SHALL read the named record under `.taskless/reports/`, delete the report by sending an HTTP `DELETE` to the recorded `deleteUrl`, the URL tskl.es returned for that purpose, and on a 204 remove the record and print a one-line confirmation that says cached copies may be served for up to a day, as the tskl.es delete contract states. A 404 (`not_available`: never issued, already deleted, expired, or not yet propagated) SHALL exit non-zero with `REPORT_NOT_AVAILABLE`, SHALL NOT be retried, and SHALL keep the record. A record named outside `.taskless/reports/`, or not a `.json` file, SHALL exit non-zero with `INVALID_INPUT` without reading or removing it. A record that does not exist SHALL exit non-zero with `REPORT_NOT_FOUND`. A failed delete SHALL leave the record in place.

#### Scenario: Deleting a report

- **WHEN** a user runs `taskless report --delete=2026-10-13_142200.json` and the service confirms the deletion
- **THEN** the record SHALL be removed
- **AND** the command SHALL print a confirmation and exit 0

#### Scenario: A report tskl.es no longer has

- **WHEN** the service answers the delete with 404
- **THEN** the command SHALL exit non-zero with `REPORT_NOT_AVAILABLE`
- **AND** SHALL send no second request
- **AND** the record SHALL remain on disk

#### Scenario: A record outside the records directory is refused

- **WHEN** a user runs `taskless report --delete=../notes.json`
- **THEN** the command SHALL exit non-zero with `INVALID_INPUT`
- **AND** SHALL send no request and remove no file

#### Scenario: A failed delete keeps the credential

- **WHEN** the service refuses or cannot be reached
- **THEN** the record SHALL remain on disk
- **AND** the command SHALL exit non-zero
