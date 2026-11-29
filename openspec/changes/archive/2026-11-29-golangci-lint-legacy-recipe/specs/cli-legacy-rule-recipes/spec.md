## MODIFIED Requirements

### Requirement: Legacy recipes use what a tool ships before anything is written

Every `create-legacy-rule` recipe, generic or per-tool, SHALL direct the agent to first establish whether a rule the tool already ships solves the request, including the tool's configurable catch-all rules. A recipe SHALL name the catch-all rules for its tool explicitly, because a search for the request's subject does not surface a catch-all rule.

A per-tool recipe SHALL state the check its tool always performs first:

- Ruff: whether `banned-api` (TID251) covers the request.
- ESLint: whether a core rule covers it, with `no-restricted-syntax` and `no-restricted-imports` (and their `@typescript-eslint/` counterparts) named as the catch-alls, before any plugin.
- Biome: whether an existing rule makes the problem go away, with `noRestrictedImports` and `noRestrictedGlobals` named as the catch-alls.
- Oxlint: whether an existing rule makes the problem go away, with `no-restricted-imports` and `no-restricted-globals` named as the catch-alls. The recipe SHALL state that Oxlint has no `no-restricted-syntax`.
- pylint: whether a shipped message or the `deprecated-modules`, `preferred-modules`, or `bad-functions` options cover it.
- flake8: whether `banned-modules` from `flake8-tidy-imports` covers it. The flake8 recipe SHALL NOT include a discovery step.
- golangci-lint: whether `forbidigo` or `depguard` covers it. The recipe SHALL state that neither is a no-op when unconfigured, and SHALL direct the agent to write settings in the config version the file already uses: `linters.settings` for a `version: "2"` config, `linters-settings` otherwise.

#### Scenario: Ruff tries banned-api first

- **WHEN** the agent follows the Ruff recipe for a request to forbid an API
- **THEN** the recipe SHALL direct it to check `banned-api` before any other step

#### Scenario: ESLint tries a core rule before a plugin

- **WHEN** the agent follows the ESLint recipe
- **THEN** it SHALL check core rules and the named catch-alls before considering any plugin from the curated list

#### Scenario: flake8 goes straight to its catch-all

- **WHEN** the agent follows the flake8 recipe
- **THEN** it SHALL be directed to `banned-modules` without a rule-discovery step

#### Scenario: golangci-lint tries its catch-alls first

- **WHEN** the agent follows the golangci-lint recipe
- **THEN** it SHALL check `forbidigo` and `depguard` before searching the bundled linters for one that fits

#### Scenario: A golangci-lint config keeps its version

- **WHEN** the repository's golangci-lint config has no `version: "2"` key
- **THEN** the agent SHALL write the linter's settings under `linters-settings`
- **AND** SHALL NOT migrate the config to v2 as a side effect
