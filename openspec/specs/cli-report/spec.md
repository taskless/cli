# cli-report Specification

## Purpose

Defines `taskless report`: the command that turns a repository's Taskless rules, plus what the agent learned in its session, into a redacted ReportV1, previews it locally or publishes it to tskl.es as an unlisted page, and the `report` agent topic that drives it.

## Requirements

### Requirement: Report subcommand exists with a draft mode, a publish mode, and delete

The CLI SHALL provide a `taskless report` subcommand accepting the standard `--dir` working-directory flag. Invoked with no mode flag it SHALL print a draft. Invoked with `--from=<path>` it SHALL publish, unless `--preview` is also given, in which case it SHALL show the finished report and publish nothing. `taskless report --delete=<record>` SHALL delete a previously published report. `--from` and `--delete` SHALL be mutually exclusive; supplying both SHALL exit non-zero with `INVALID_INPUT`. The subcommand SHALL require no authentication in any mode, and SHALL bootstrap `.taskless/` before reading or writing under it.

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

### Requirement: The draft states what the CLI knows and what the agent must supply

`taskless report` with no mode flag SHALL print a single JSON object to stdout and exit 0. The object SHALL contain every report field the CLI can establish from the working directory: the producer (`kind: "cli"` and this build's version), the scope derived from the repository's `origin` remote, one entry per rule directory under `.taskless/rules/` with its id, engine, tier, language, and test status and fixtures, and what the rules find in the code today as the CLI measured it. It SHALL also contain `missing`, a list naming each fact the agent must supply before the report can publish. A fact the CLI can establish SHALL NOT appear in `missing`.

The draft SHALL NOT perform any network call.

#### Scenario: A repository with local rules

- **WHEN** `.taskless/rules/` holds three `sg` rules and one `vale` rule and the user runs `taskless report`
- **THEN** stdout SHALL be a JSON object listing four rules, each with `tier: "cli"`, its engine, and its test status
- **AND** each rule SHALL carry its measured `violations` and `files`, and the draft SHALL carry `findings`
- **AND** `missing` SHALL name the session facts still required, including `history`
- **AND** the draft SHALL carry no value inputs

#### Scenario: A GitHub origin becomes a GitHub scope

- **WHEN** the repository's `origin` is a GitHub remote
- **THEN** the draft's scope SHALL carry `provider: "github"` with the owner, repository, and canonical URL

#### Scenario: Any other origin becomes an unnamed scope

- **WHEN** the repository has no `origin`, or a non-GitHub `origin`
- **THEN** the draft's scope SHALL carry `provider: "none"` with a label

#### Scenario: The draft is offline

- **WHEN** `taskless report` runs with no network available
- **THEN** it SHALL print the draft and exit 0

### Requirement: The agent supplies session facts, not a report

`taskless report --from=<path>` SHALL read a facts file, not a ReportV1. The facts file SHALL carry only what the agent knows from its session: the history counts and the window they were mined over, per-rule titles, an `explain` for every rule (the agent's take, in one or two sentences, on why the rule is worth holding in this codebase), and `surfaced` counts (the merged pull requests in the window whose review raised the rule's pattern, and the review comments that asked for it), optionally per-rule `sources` (the kinds of source the rule came from) and `evidence` (a count of explicit call-outs per kind), rules authored into an existing linter (`legacy` tier), runtime-shaped candidates the agent did not author (`cloud` tier) each with `estimatedViolations`, the agent's estimate of how many instances of the candidate's pattern are in the code today, optionally, for a rule under `.taskless/rules/`, `examples` (the fixture case to publish on either side), the agent's own redaction counts, and the fixtures it elects to withhold. The facts file SHALL NOT accept any value input: no token, call, price, time, or rate estimate. The CLI SHALL merge the facts with what it establishes itself, and SHALL treat its own values as authoritative for every field it can establish.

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

### Requirement: The CLI redacts and withholds before publishing

tskl.es performs no redaction of its own. Before publishing, the CLI SHALL scan every fixture and every string supplied by the facts file for secrets, email addresses, host names, IP addresses, and phone numbers. A fixture containing a match SHALL be withheld in full, never partially masked: its code SHALL be omitted, its side SHALL be recorded in that rule's `withheld`, and `redaction.withheldFixtures` SHALL count it. A match in any other agent-supplied string SHALL refuse the publish with `REPORT_REDACTION`, naming the field, so the agent can rewrite it. A fixture whose code exceeds the schema's length limit SHALL be withheld the same way.

`redaction.counts` SHALL be the sum of the agent's declared counts and the CLI's own matches per category. `redaction.policyVersion` SHALL identify the CLI's redaction policy.

#### Scenario: A secret in a fixture withholds the fixture

- **WHEN** a rule's failing fixture contains an AWS access key
- **THEN** the published rule SHALL have `tests.fail: null` and `"fail"` in `tests.withheld`
- **AND** `redaction.counts.secret` SHALL include that match
- **AND** no part of the fixture SHALL appear in the published payload

#### Scenario: An email in a rule title refuses the publish

- **WHEN** the facts give a rule a title containing an email address
- **THEN** the command SHALL exit non-zero with `REPORT_REDACTION` naming that rule's title
- **AND** SHALL perform no network call

#### Scenario: Every agent-supplied rule string is screened

- **WHEN** the facts give any rule an `explain`, a legacy rule a `tool` or `language`, or a cloud candidate a `language` or `id`, containing an email address or a host name
- **THEN** the command SHALL exit non-zero with `REPORT_REDACTION` naming that field

#### Scenario: The agent's counts are carried

- **WHEN** the facts declare `person: 2` and the CLI matches no person names
- **THEN** `redaction.counts.person` SHALL be 2

### Requirement: The payload is validated against the vendored ReportV1 schema before it is sent

The CLI SHALL carry a vendored copy of the ReportV1 schema published at `https://tskl.es/api/v1/schema`, refreshed by a generate script and committed. The assembled payload SHALL be validated against it, and SHALL be measured against the publish size limit, before any network call. A payload that fails either check SHALL NOT be sent.

#### Scenario: An invalid payload is never sent

- **WHEN** the assembled payload fails the vendored schema
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID` naming each failing path
- **AND** SHALL perform no network call

#### Scenario: An oversized payload is never sent

- **WHEN** the assembled payload exceeds 262,144 bytes
- **THEN** the command SHALL exit non-zero with `REPORT_TOO_LARGE`
- **AND** SHALL perform no network call

### Requirement: Publishing follows the tskl.es retry contract

The CLI SHALL publish with `POST https://tskl.es/api/v1/reports` and SHALL always publish with `private` retention. It SHALL retry only on a `publish_failed` (502) response, a bounded number of times. It SHALL NOT retry after a timeout or a dropped connection, since the report may have been published; it SHALL instead exit non-zero with `REPORT_PUBLISH_UNKNOWN`, stating that a report may exist and that re-running may create a duplicate. A `rate_limited` (429) response SHALL exit non-zero with `REPORT_RATE_LIMITED` and SHALL NOT be retried automatically. A `validation_error` (400) SHALL exit non-zero with `REPORT_INVALID` carrying the service's details.

#### Scenario: A 502 is retried

- **WHEN** the first publish attempt returns 502 and the second returns 201
- **THEN** the command SHALL succeed

#### Scenario: A timeout is not retried

- **WHEN** a publish attempt times out
- **THEN** the command SHALL NOT send a second request
- **AND** SHALL exit non-zero with `REPORT_PUBLISH_UNKNOWN`

#### Scenario: A rate limit is surfaced

- **WHEN** the publish returns 429
- **THEN** the command SHALL exit non-zero with `REPORT_RATE_LIMITED` and SHALL NOT retry

### Requirement: A published report is recorded and summarized

On a 201 response the CLI SHALL write `.taskless/reports/<YYYY-MM-DD_HHMMSS>.json` (UTC) holding the report URL, the delete credential exactly as the service returned it, and the expiry. When a record by that name already exists, the CLI SHALL instead write `<YYYY-MM-DD_HHMMSS>_<n>.json`, with the smallest `n` from 2 upward that is free, and SHALL NOT overwrite any existing record. When the record cannot be written at all, the report is live and the record was its only copy of the delete credential, so the CLI SHALL exit non-zero with `REPORT_RECORD_FAILED`, with a message stating that the report is live and giving its URL and its delete credential; with `--json` the error envelope SHALL also carry them as `url` and `deleteUrl`, with the expiry as `expiresAt`. Otherwise it SHALL then print a brief summary rendered from a CLI template: one line per rule giving its title and tier, followed by the rule's evidence counts by kind; when the report carries `findings`, a line stating how many problems the rules found in how many files in the code today, and when it does not, a line stating that the problems were not counted, with the reason where the CLI knows it: the draft's `unmeasured` reason, the ids of the `legacy` rules that withdrew the counts, or both; a line stating how many review comments across how many pull requests raised the rules' patterns over the window; the report URL; the expiry; and one sentence stating the report can be deleted after review. A rule's evidence counts SHALL name each kind separately: `"review comment"` / `"review comments"` from `surfaced.reviewComments`, `"fix-up commit"` / `"fix-up commits"` from `evidence.commits`, `"issue"` / `"issues"` from `evidence.issues`, `"agent file"` / `"agent files"` from `evidence["agent-files"]`, `"convention"` / `"conventions"` from `evidence.conventions`, `"doc"` / `"docs"` from `evidence.docs`, and `"test"` / `"tests"` from `evidence.tests`. Each kind SHALL be shown only when above zero, ordered largest count first, with `reviews`-group kinds (`reviews`, `commits`, `issues`) before `conventions`-group kinds (`agent-files`, `conventions`, `docs`, `tests`) on a tie and schema order preserved within each group; a rule with no non-zero evidence counts shows its title and tier alone. The summary SHALL NOT present a monthly rate. With `--json` it SHALL instead print a JSON object carrying the URL, the expiry, the record's path, and the rendered summary. When the record is written, the delete credential SHALL NOT appear on stdout in either form.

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
- **AND** SHALL state that the problems in the code today were not counted

#### Scenario: The summary says why the scan was not counted

- **WHEN** a publish succeeds and the draft carried an `unmeasured` reason
- **THEN** the summary SHALL give that reason on the line stating the problems were not counted

#### Scenario: The summary names the legacy rules that withdrew the counts

- **WHEN** a publish succeeds, the draft was measured, and the facts list a `legacy` rule
- **THEN** the summary SHALL state that the problems were not counted because the CLI does not run another linter's rules, naming that rule's id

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

### Requirement: Report emits intent telemetry without report content

The `report` subcommand SHALL emit `cli_report_drafted` for a draft, `cli_report_published` on a successful publish carrying only rule counts by tier and the gate's outcome, `cli_report_refused` carrying the refusal code, and `cli_report_deleted` on a successful delete. No event SHALL carry the report URL, the delete credential, any rule title, or any fixture.

#### Scenario: A publish event carries counts only

- **WHEN** a report publishes
- **THEN** PostHog SHALL receive `cli_report_published` with per-tier rule counts
- **AND** the event SHALL NOT contain the report URL or the delete credential

### Requirement: The CLI measures what the rules find today

The CLI SHALL measure, itself, how often each written rule matches the repository's code, by running the project's static rules over the whole project as `taskless check --anonymous` would. The measurement SHALL perform no network call and SHALL NOT change `taskless check`'s own output or exit code. For each rule under `.taskless/rules/` it SHALL record `violations`, the number of results attributed to that rule, and `files`, the number of distinct files among those results. It SHALL record `findings.violations`, the sum of every rule's `violations`, and `findings.files`, the number of distinct files with at least one result of any rule, so a file that breaks several rules counts once. File identity SHALL be the path relative to the repository root.

The counts SHALL be all-or-nothing. The CLI SHALL record them only when every written rule in the report is one it ran and every result it collected, other than ast-grep's own unused-suppression hints, is attributed to one of them. When any written rule is a `legacy` rule, or a rule under `.taskless/rules/runtime/`, or when the scan reports an engine or plan failure, or when any other result names a rule id that no written rule has, the CLI SHALL record no `findings` and no rule SHALL carry `violations` or `files`. The facts file SHALL NOT supply any of these values.

ast-grep reports an `ast-grep-ignore` directive that suppresses nothing as a hint under its built-in id `unused-suppression`, including a directive naming a rule Taskless does not run. The CLI SHALL leave these hints out of every count and SHALL NOT treat them as results naming an unknown rule. It SHALL recognize a hint by ast-grep's own message as well as the id, so that a written rule whose id is `unused-suppression` is counted by its own matches, and a rule whose body carries that id under a differently named directory still omits every count.

#### Scenario: Every written rule is measured

- **WHEN** `.taskless/rules/` holds three `sg` rules and one `vale` rule, the facts list no `legacy` rules, and the scan finds 4, 75, 0 and 12 results for them
- **THEN** each of the four rules SHALL carry its own `violations` and `files`
- **AND** `findings.violations` SHALL be 91

#### Scenario: A file broken by two rules counts once

- **WHEN** one file holds results from two different rules, and no other file holds results
- **THEN** each of the two rules SHALL carry `files: 1`
- **AND** `findings.files` SHALL be 1

#### Scenario: A rule with no results is measured as zero

- **WHEN** a written rule under `.taskless/rules/sg/` matches nothing and every other condition for counts holds
- **THEN** that rule SHALL carry `violations: 0` and `files: 0`

#### Scenario: A legacy rule omits every count

- **WHEN** the facts list a `legacy` rule
- **THEN** the report SHALL carry no `findings`
- **AND** no rule SHALL carry `violations` or `files`

#### Scenario: A local runtime rule omits every count

- **WHEN** `.taskless/rules/runtime/` holds a rule
- **THEN** the report SHALL carry no `findings`
- **AND** no rule SHALL carry `violations` or `files`

#### Scenario: An engine failure omits every count

- **WHEN** an engine fails during the scan
- **THEN** the report SHALL carry no `findings`
- **AND** no rule SHALL carry `violations` or `files`

#### Scenario: A result the CLI cannot attribute omits every count

- **WHEN** the scan returns a result whose rule id names no rule in the report, and the result is not ast-grep's own unused-suppression hint
- **THEN** the report SHALL carry no `findings`
- **AND** no rule SHALL carry `violations` or `files`

#### Scenario: An unused suppression does not cost the counts

- **WHEN** the scan returns results for the written rules together with ast-grep's `unused-suppression` hints
- **THEN** the report SHALL carry `findings` and every written rule SHALL carry `violations` and `files`
- **AND** no count SHALL include a hint, or a file holding only hints

#### Scenario: A written rule named unused-suppression keeps its own matches

- **WHEN** `.taskless/rules/sg/unused-suppression/` holds a rule with that id, and the scan returns its matches together with ast-grep's hints under the same id
- **THEN** that rule's `violations` and `files` SHALL count its matches and not the hints

#### Scenario: Candidates never carry counts

- **WHEN** the facts list a `cloud` candidate and every written rule is measured
- **THEN** the candidate SHALL carry no `violations` or `files`, only the agent's `estimatedViolations`
- **AND** `findings` SHALL count only the written rules
- **AND** no written rule SHALL carry `estimatedViolations`

#### Scenario: The facts cannot supply counts

- **WHEN** the facts file gives a rule `violations` or `files`, or gives a top-level `findings`
- **THEN** the command SHALL refuse the field as unknown under `REPORT_INVALID`

### Requirement: Publishing is gated on three working Taskless rules

`taskless report --from` SHALL refuse to publish unless the merged report holds at least three Taskless rules. A Taskless rule is one in the `cli` tier, or one in the `legacy` tier that the agent authored into the repository's own linter; either way, its test status SHALL be neither `fail` nor `refused`. Rules in the `cloud` tier SHALL NOT count toward the three; they are carried in addition. A refusal SHALL exit non-zero with `REPORT_INSUFFICIENT`, SHALL state how many of the required three exist, and SHALL perform no network call.

#### Scenario: Too few local rules

- **WHEN** the merged report holds two passing `sg` rules and four `cloud` candidates
- **THEN** the command SHALL exit non-zero with `REPORT_INSUFFICIENT`
- **AND** the message SHALL state that two of the required three local rules exist

#### Scenario: Legacy rules the agent wrote count

- **WHEN** the merged report holds one passing `sg` rule and two `legacy` rules the agent authored into the repository's eslint config
- **THEN** the gate SHALL count three rules and SHALL NOT refuse

#### Scenario: A failing rule does not count

- **WHEN** one of three local rules has test status `fail`
- **THEN** the gate SHALL count two local rules

### Requirement: The payload carries no value inputs

The CLI SHALL NOT send any value input or rate. tskl.es estimates reviewer time, agent tokens, and dollars itself, from `findings`, each rule's `surfaced`, and each cloud candidate's `estimatedViolations`. The payload SHALL carry no `projection`, and no rule SHALL carry `complexity`. The facts file SHALL NOT accept rates.

#### Scenario: Rates in the facts are not accepted

- **WHEN** the facts file includes a `perMonth` value
- **THEN** the command SHALL refuse it as an unknown field under `REPORT_INVALID`

#### Scenario: The payload sends no projection

- **WHEN** a report publishes
- **THEN** it SHALL carry no `projection`
- **AND** no rule SHALL carry `complexity`

### Requirement: A report can be previewed without publishing

`taskless report --from=<path> --preview` SHALL make every check a publish makes before its network call (the facts schema, the three-rule gate, redaction, the vendored ReportV1 schema, and the size limit), with the same error codes, and SHALL then print the finished results and exit 0. It SHALL NOT contact tskl.es, and SHALL NOT write a record under `.taskless/reports/`.

The results SHALL be rendered from a CLI template: one line per rule giving its title, tier, and evidence counts by kind as the published summary gives them, followed by the problems and files the CLI counted for it, or for a `cloud` candidate its `estimatedViolations` labelled as an estimate; then the published summary's lines for the problems found in the code today and for what review raised over the window; and a line stating that the report has not been published. A rule that was not measured SHALL carry no problem count. With `--json` it SHALL instead print a JSON object carrying `ok: true`, `published: false`, and the rendered results as `summary`.

`--preview` without `--from` SHALL exit non-zero with `INVALID_INPUT`, and SHALL NOT print a draft, publish, or delete anything.

A preview SHALL emit `cli_report_previewed` carrying only what `cli_report_published` carries, and SHALL NOT emit `cli_report_published`.

#### Scenario: A preview publishes nothing

- **WHEN** a user runs `taskless report --from=<path> --preview` with facts that would publish
- **THEN** the command SHALL exit 0 and print each rule's title with what it found
- **AND** SHALL state that the report has not been published
- **AND** no request SHALL reach tskl.es and no record SHALL be written

#### Scenario: A preview refuses what a publish would refuse

- **WHEN** a user previews facts for a repository with two working Taskless rules
- **THEN** the command SHALL exit non-zero with `REPORT_INSUFFICIENT`

#### Scenario: A previewed report publishes from the same facts

- **WHEN** a preview succeeds and the user then runs `taskless report --from=<path>` with the same facts
- **THEN** the report SHALL publish

#### Scenario: A candidate's count is labelled as an estimate

- **WHEN** a previewed report carries a `cloud` candidate with `estimatedViolations` of 5
- **THEN** its line SHALL say that 5 is an estimate

#### Scenario: Preview needs a facts file

- **WHEN** a user runs `taskless report --preview`, or `taskless report --delete=<record> --preview`
- **THEN** the command SHALL exit non-zero with `INVALID_INPUT` and delete nothing

### Requirement: The report recipe shows the results, publishes on a yes, and deletes on request

The CLI SHALL embed a `report` recipe following the canonical recipe template. It SHALL instruct the agent to: run `taskless report` and read `missing`; supply each missing fact from its session, writing the facts to `.taskless/.tmp-report.json`; give every rule an `explain` of one or two sentences saying what goes wrong without the rule and what holding it buys, grounded in what the session saw and carrying no counts; count each rule's `surfaced` by the method the recipe states; give every rule `sources` and `evidence`, counted by the method the recipe states; give each cloud candidate an `estimatedViolations` from what it saw while mining; run `taskless report --from` that path with `--preview`; on `REPORT_INSUFFICIENT`, ask the user only what would let it author the rules or establish the facts the refusal names, then retry; on success, show the results in the conversation; ask whether the user wants a webpage version; on a yes, and only then, run `taskless report --from` that path and give the user the link, its expiry, and that the page can be deleted if they ask; delete the facts file whether or not it published; and on a request to delete, run `taskless report --delete` with the record. The recipe SHALL embed the facts schema and SHALL state that tskl.es does not redact, so anything the agent cannot vouch for is to be withheld.

The webpage question SHALL be scripted, and the agent SHALL put it to the user word for word, after the results and last in its message. It SHALL say that the page is published to tskl.es, that it is unlisted, that anyone with the link can read it without a login, what it shows, that it expires after 30 days, and that it can be deleted sooner. The recipe SHALL state that only a yes to this question publishes, that an earlier yes such as the one that started onboarding does not, and that on any other answer the agent publishes nothing and does not ask again. The question SHALL be asked even when the user requested a report.

The counting method SHALL be a single procedure: a pull request counts toward a rule's `surfaced.prs` when it merged inside the window and at least one review comment on it asked for the change the rule enforces; a comment counts toward `surfaced.reviewComments` when a reader of that comment would say it asks for that change. Only review comments count toward `surfaced`: the recipe SHALL state that a fix-up commit, a `git blame` date, or a finding in the code today is not a review comment and SHALL NOT be counted toward either field. Every author counts: a comment from a bot account or from the pull request's own author SHALL count the same as a reviewer's, since each one spends cycles, tokens, time, or money. The recipe SHALL direct the agent to judge each comment by reading it, not by matching keywords.

The recipe SHALL define, for every kind `evidence` counts, what one call-out is: a line in an agent file (`agent-files`); a code comment such as TODO, FIXME, XXX or HACK asking for the pattern (`conventions`); a passage in the documentation, doc annotations such as `@deprecated` included (`docs`); a test that pins the behaviour (`tests`); a commit inside the window that made the fix (`commits`); and an issue, ticket, recorded decision, or comment on one that asked for it (`issues`). It SHALL state that code which merely follows a pattern is not a call-out, that commits are counted inside the window while every other kind is counted as found at publish, that `reviews` has no `evidence` count because `surfaced.reviewComments` is its count, that a listed `commits`, `issues`, `docs`, or `tests` needs its count, and that `sources` and `evidence` name kinds only, never a path, file name, commit, or issue.

Whenever the agent restates the report's numbers in its own words, the recipe SHALL require it to keep counts the CLI measured in the code today, counts mined from review history over the window, and its own estimates for cloud candidates apart, and to say which is which.

The recipe SHALL NOT ask the agent for any value input: tskl.es estimates reviewer time, agent tokens, and dollars itself.

#### Scenario: The recipe asks questions only on refusal and before publishing

- **WHEN** the `report` recipe's steps are read
- **THEN** the only steps that permit a question to the user SHALL be the one handling `REPORT_INSUFFICIENT` and the one asking whether to publish

#### Scenario: The question comes between the results and the publish

- **WHEN** the `report` recipe's steps are read
- **THEN** the step that shows the results SHALL come before the webpage question, and the command that publishes SHALL come after it
- **AND** the question SHALL say that the page is unlisted and that anyone with the link can read it

#### Scenario: A user who declines has the results

- **WHEN** the user answers the webpage question with anything but a yes
- **THEN** the recipe SHALL direct the agent to publish nothing and delete the facts file
- **AND** the results SHALL already have been shown in the conversation

#### Scenario: The recipe embeds the facts schema

- **WHEN** an agent runs `taskless agent report`
- **THEN** stdout SHALL open with `# Topic: report` and contain the JSON Schema for the facts file

#### Scenario: The recipe states one counting method

- **WHEN** an agent runs `taskless agent report`
- **THEN** stdout SHALL state how to count `surfaced.prs` and `surfaced.reviewComments`, including that bot and author comments count
- **AND** SHALL NOT ask for a count of fixes

#### Scenario: Only review comments count as surfaced

- **WHEN** an agent runs `taskless agent report`
- **THEN** the `## Counting evidence` section SHALL state that a fix-up commit, a `git blame` date, and a finding in the code today are not review comments and do not count toward `surfaced`

#### Scenario: The recipe defines a call-out for every counted kind

- **WHEN** an agent runs `taskless agent report`
- **THEN** the `## Counting evidence` section SHALL state what one call-out is for `agent-files`, `conventions`, `docs`, `tests`, `commits`, and `issues`
- **AND** SHALL state that code which merely follows a pattern is not counted
- **AND** SHALL state that `sources` and `evidence` name kinds, never paths, files, commits, or issues

#### Scenario: The recipe asks for an explanation of every rule

- **WHEN** an agent runs `taskless agent report`
- **THEN** stdout SHALL contain an `## Explaining a rule` section asking for one or two sentences on why each rule, written or candidate, is worth holding in this codebase
- **AND** that section SHALL tell the agent to leave counts out of `explain`

#### Scenario: The recipe asks for a candidate estimate and no value input

- **WHEN** an agent runs `taskless agent report`
- **THEN** the step that supplies facts SHALL direct the agent to give each cloud candidate an `estimatedViolations`
- **AND** SHALL NOT mention `contextTokens` or `callsPerCatch`

### Requirement: The report shows an ordinary example the rule reads

For each `sg` and `vale` rule the draft SHALL carry, on each side, the code of one file from one fixture case under `tests/fail/` and `tests/pass/`, and SHALL name that case in the rule's `tests.examples`. The file SHALL be one the rule reads, as the engine itself decides it: a file the rule's `files:`, `ignores:`, or `.vale.ini` matchers exclude SHALL NOT be the example, because in a `pass/` case it can hold code that violates the rule.

The CLI SHALL prefer a case none of whose files the rule's scope excludes, and SHALL take a case that holds an excluded file only when no other case on that side has anything to show. Among equals it SHALL take the first in name order. A side with no file the rule reads, or whose cases or engine cannot be run, SHALL carry no example.

The facts MAY name, in a rule's `examples`, the case to publish as `pass`, `fail`, or both. The CLI SHALL publish that case, still taking only a file the rule reads. A name that is not a case on that side, a case holding no file the rule reads, or `examples` on a runtime rule SHALL be refused under `REPORT_INVALID`, naming the rule and the side, before anything is sent.

#### Scenario: A case showing an exclusion publishes its clean file

- **WHEN** a rule's only `pass/` case holds an offending file its scope excludes, first in name order, and a clean file its scope admits
- **THEN** the rule's `pass` example SHALL be the clean file

#### Scenario: An ordinary case wins over an earlier exclusion case

- **WHEN** a rule has a `pass/` case holding a file its scope excludes and a later `pass/` case holding none
- **THEN** the later case SHALL be the `pass` example

#### Scenario: The facts name the case to publish

- **WHEN** the facts give a rule `examples: { pass: "wanted" }` and `tests/pass/wanted/` holds a file the rule reads
- **THEN** the published rule's `pass` fixture SHALL come from that case

#### Scenario: The facts name a case that is not there

- **WHEN** the facts give a rule `examples: { pass: "absent" }` and no such case exists
- **THEN** the command SHALL exit non-zero with `REPORT_INVALID`, naming the rule, the side, and the cases there are
- **AND** nothing SHALL be sent to tskl.es
