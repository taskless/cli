## MODIFIED Requirements

### Requirement: Recipes teach the Taskless ignore comment first

Every recipe that says how to suppress a finding SHALL give `taskless-ignore: <rule-id>` as the form to use, for a rule of any engine. The `check` recipe SHALL document the line, region and file forms, where each has to go, the prose form that keeps a Markdown list intact, and what to do in a file type without comments. It SHALL say that a region needs its end, and which lines a region covers. It SHALL say that the engines' own directives still work, and when they are the better choice. The recipes SHALL direct the agent to suppress a finding only with the user's agreement.

#### Scenario: An agent looks up how to suppress a finding

- **WHEN** an agent runs `taskless agent check --section=suppressing-a-finding`
- **THEN** the first form shown SHALL be `taskless-ignore: <rule-id>`
- **AND** the agent SHALL NOT need to know the rule's engine to use it

#### Scenario: An agent looks up how to ignore a run of lines

- **WHEN** an agent runs `taskless agent check --section=suppressing-a-finding`
- **THEN** it SHALL show `taskless-ignore-start: <rule-id>` with `taskless-ignore-end: <rule-id>`
