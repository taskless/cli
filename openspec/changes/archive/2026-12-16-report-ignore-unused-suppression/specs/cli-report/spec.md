## MODIFIED Requirements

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
