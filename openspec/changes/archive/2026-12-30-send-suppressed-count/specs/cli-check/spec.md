## MODIFIED Requirements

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
