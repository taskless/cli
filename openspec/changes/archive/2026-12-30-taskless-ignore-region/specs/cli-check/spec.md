## ADDED Requirements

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
