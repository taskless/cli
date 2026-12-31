## ADDED Requirements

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

When an authenticated `check` suppressed at least one finding by a `taskless-ignore` or `taskless-ignore-file` comment, its run report SHALL carry `suppressed` with the `total` and one entry per rule with `engine`, `ruleId` and `total`. The report's `summary` SHALL still equal the printed `summary` and SHALL NOT include them. The report SHALL NOT carry a suppressed finding's path, line or reason. The CLI SHALL NOT send the field until the service accepts it.

#### Scenario: An ignored finding is counted apart

- **WHEN** an authenticated run reports one finding and suppresses two of the rule `no-eval`
- **THEN** the run report's `summary.total` SHALL be 1
- **AND** `suppressed` SHALL give `no-eval` a total of 2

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
