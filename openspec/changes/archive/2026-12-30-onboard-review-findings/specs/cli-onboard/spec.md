## ADDED Requirements

### Requirement: Onboarding reviews what its rules find before the report

After the step that writes rules, and before the steps that mark onboarding complete and hand off to the report, the onboard recipe SHALL direct the agent to look for false positives: run `taskless check --json --summary` to see which rules fire and how often, run `taskless check --json --rule=<id>` for each rule whose count is surprising and read that rule's findings, narrow a rule that fires on code it should leave alone, add that code to the rule as a `pass` case, run `taskless verify` on it, and repeat. It SHALL direct the agent to delete a rule it cannot narrow. It SHALL direct the agent to use these commands rather than reading a whole `check --json` or running an engine's binary itself. The step SHALL ask the user nothing.

The recipe SHALL state that these commands do not run a rule written into the repository's own linter.

#### Scenario: Both flags are learned from the onboarding recipe alone

- **WHEN** an agent reads only the outline `taskless agent onboard` prints
- **THEN** it SHALL contain `check --json --summary` and `check --json --rule=<id>`
- **AND** both SHALL appear after the step that writes rules and before the step that builds the report

#### Scenario: A rule with a false positive is narrowed

- **WHEN** a rule's findings include code the rule should leave alone
- **THEN** the recipe SHALL direct the agent to narrow the rule, add that code as a `pass` case, verify the rule, and run the summary again
