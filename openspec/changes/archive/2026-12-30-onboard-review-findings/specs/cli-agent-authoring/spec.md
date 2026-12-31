## ADDED Requirements

### Requirement: The local static recipes try a finished rule on real code

The `create-sg-rule` and `create-vale-rule` recipes SHALL direct the agent, once the rule verifies, to try it on the repository's own code, naming `taskless check --json --rule=<id>` for that rule's findings alone and `taskless check --json --summary` for every rule's count without the findings. They SHALL direct the agent to read the findings for false positives and, when there are any, to narrow the rule, add the code as a `pass` case, and return to the verification step.

#### Scenario: Each recipe names both commands

- **WHEN** an agent reads the outline of `create-sg-rule` or `create-vale-rule`
- **THEN** its reporting step SHALL contain `check --json --rule=<id>` and `check --json --summary`
