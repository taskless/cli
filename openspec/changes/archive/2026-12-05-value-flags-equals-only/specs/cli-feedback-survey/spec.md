## MODIFIED Requirements

### Requirement: The feedback subcommand records dismissals and sends responses

The CLI SHALL provide a `feedback` subcommand with two verbs. `feedback dismiss` SHALL capture `survey dismissed` with the rule survey's `$survey_id` and advance that survey's `next_ask`. `feedback send --from=<path>` SHALL read a JSON file, validate it against the feedback payload schema, and capture `survey sent` with the `$survey_id` of the survey the payload's `kind` selects; for a `rule` payload it SHALL also advance `next_ask`. Both verbs SHALL accept `--dir`. Neither SHALL require `.taskless/` to exist, run migrations, or write into the project. `feedback send` SHALL NOT delete its input file.

When the telemetry client is disabled, `feedback dismiss` SHALL print a single line saying nothing was sent and exit zero. `feedback send` SHALL still validate the payload first, and on a valid payload SHALL send nothing, print that telemetry is disabled so nothing was sent, name `https://github.com/taskless/cli/issues` as the place to report instead, and exit zero.

The `taskless agent` topic index SHALL list `feedback` and `bug-report` and SHALL NOT list `rule-feedback`. `taskless agent rule-feedback` SHALL still serve the `rule-feedback` recipe.

#### Scenario: Dismiss

- **WHEN** an agent runs `taskless feedback dismiss`
- **THEN** PostHog SHALL receive `survey dismissed` with the rule survey's `$survey_id`
- **AND** the command SHALL exit zero

#### Scenario: Send a valid payload

- **WHEN** an agent runs `taskless feedback send --from=.taskless/.tmp-feedback.json` with a payload that passes validation
- **THEN** PostHog SHALL receive `survey sent` carrying the `$survey_id` for the payload's `kind` and one `$survey_response_<question id>` per answered question, and no other survey-specific property
- **AND** the command SHALL exit zero and leave the input file in place

#### Scenario: Each kind reaches its own survey

- **WHEN** valid payloads of kind `rule`, `general`, and `bug` are each sent
- **THEN** their `survey sent` events SHALL carry `$survey_id` `01a0c7b9-dfe4-0000-d05e-ce253e90a68c`, `01a11da4-3948-0000-4ae4-c9da9321801e`, and `01a11da7-27a2-0000-0f4e-6d3e1f89f385` respectively

#### Scenario: Send an invalid payload

- **WHEN** the payload is missing a required key, has no `kind` or an unknown `kind`, or `completed` is not one of the allowed values
- **THEN** the command SHALL exit non-zero with `INVALID_INPUT`, naming the failing field
- **AND** no survey event SHALL be captured and `next_ask` SHALL be unchanged

#### Scenario: Telemetry disabled

- **WHEN** `DO_NOT_TRACK=1` and an agent runs `feedback dismiss`, or runs `feedback send` with a valid payload of any kind
- **THEN** the command SHALL send nothing and exit zero
- **AND** `feedback send` SHALL print that telemetry is disabled and name `https://github.com/taskless/cli/issues`

#### Scenario: Telemetry disabled does not excuse an invalid payload

- **WHEN** `DO_NOT_TRACK=1` and the payload fails validation
- **THEN** the command SHALL exit non-zero with `INVALID_INPUT`

#### Scenario: Not in the index

- **WHEN** an agent runs `taskless agent`
- **THEN** the printed index SHALL NOT list `rule-feedback`

#### Scenario: The user-initiated channels are in the index

- **WHEN** an agent runs `taskless agent`
- **THEN** the printed index SHALL list `feedback` and `bug-report`
