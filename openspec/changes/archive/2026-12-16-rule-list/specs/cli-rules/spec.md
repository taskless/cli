## ADDED Requirements

### Requirement: Rule list names the rules in the project

`taskless rule list` SHALL print every rule directory under `.taskless/rules/<engine>/` for the engines this CLI knows, grouped by engine and sorted by id, giving each rule's id, engine, and directory relative to the project root. It SHALL NOT call the service, require authentication, or write to the project. With `--json` it SHALL print `{ success: true, rules: [{ ruleId, engine, path }] }`.

It SHALL refuse a scaffold whose schema version is not the one this CLI reads, with the codes and overrides the rule-writing commands use. An absent `.taskless/` SHALL be answered as a project with no rules.

#### Scenario: Rules of every engine are listed

- **WHEN** a project holds ast-grep, Vale and runtime rules and a user runs `taskless rule list --json`
- **THEN** `rules` SHALL hold one entry per rule with its `ruleId`, `engine` and `path`

#### Scenario: An id held by two engines appears twice

- **WHEN** `.taskless/rules/sg/no-eval/` and `.taskless/rules/vale/no-eval/` both exist
- **THEN** both SHALL be listed, with different `engine` and `path` values

#### Scenario: A project without rules

- **WHEN** a user runs `taskless rule list --json` in a project with no `.taskless/`
- **THEN** the CLI SHALL exit 0 with an empty `rules`
- **AND** SHALL NOT create `.taskless/`

#### Scenario: A scaffold behind the CLI is refused

- **WHEN** `.taskless/taskless.json` records a schema version below the latest migration
- **THEN** the CLI SHALL exit 1 with `SCAFFOLD_MIGRATION_REQUIRED`
