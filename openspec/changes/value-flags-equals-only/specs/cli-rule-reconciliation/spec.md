## MODIFIED Requirements

### Requirement: Reconcile reports every rule directory

When `check` reconciles, the CLI SHALL send `POST /cli/api/v2/reconcile` with
`{ repositoryUrl, orgId?, rules }`, where `rules` holds exactly one
`{ ruleId, files: [{ path, signature }] }` for **every** rule directory under
`.taskless/rules/<engine>/`, of every engine, whatever `--rule` selects to run. `ruleId`
SHALL be the directory name. `files` SHALL list every regular file under the directory,
recursively, except files under `tests/` or the legacy `.tests/` and the operating-system metadata files
`.DS_Store`, `Thumbs.db`, and `desktop.ini`. `path` SHALL be relative to the rule directory
with `/` separators on every platform, and `signature` SHALL be the full algoVersion-1
envelope of the snapshot's bytes for that file.

#### Scenario: Every engine is reported

- **WHEN** `.taskless/rules/sg/`, `.taskless/rules/vale/`, and `.taskless/rules/runtime/` each hold rules
- **THEN** the request SHALL carry one entry per rule directory across all three engines

#### Scenario: A rule's files are reported relative to its directory

- **WHEN** runtime rule `no-env-leak-3fa9c21b` holds `check.ts` and `captures/env.yml`
- **THEN** its entry SHALL be `{ ruleId: "no-env-leak-3fa9c21b", files: [{ path: "check.ts", … }, { path: "captures/env.yml", … }] }`

#### Scenario: Fixtures are not reported

- **WHEN** a rule directory holds files under `tests/`
- **THEN** no reported path SHALL begin with `tests/`

#### Scenario: Unconverted legacy fixtures are not reported

- **WHEN** a rule directory still holds files under `.tests/` that migration 12 could not convert
- **THEN** no reported path SHALL begin with `.tests/`
- **AND** the rule SHALL NOT read as edited because of them

#### Scenario: --rule does not narrow the report

- **WHEN** a user runs `check --rule=a` in a project holding rules `a` and `b`
- **THEN** the reconcile request SHALL report both `a` and `b`
- **AND** only `a` SHALL run
