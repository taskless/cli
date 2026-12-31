## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: The report recipe drives publishing and deletion

**Reason**: The recipe published as its first result. It now shows the results, and publishes only on a yes to a question about the page.
**Migration**: Replaced by "The report recipe shows the results, publishes on a yes, and deletes on request", which keeps the counting method and every other rule.
