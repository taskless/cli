## MODIFIED Requirements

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

## ADDED Requirements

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
