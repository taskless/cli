## ADDED Requirements

### Requirement: Init names the ignore entries a project's formatter and linters need

After a successful install, `init` and the wizard SHALL report, for each of prettier, eslint, biome, oxlint, ruff and black that repository detection finds, the ignore entries that keep that tool off Taskless's files. Every such tool SHALL be given `.taskless/`; prettier SHALL also be given each reference target's Taskless skill directory. Each entry SHALL name the file the entries go in and SHALL render them in that tool's own syntax.

For eslint, the entries SHALL be a flat-config `ignores` object when the project has a flat config, or has no ESLint config file at all, and SHALL be `.eslintignore` lines when it has only a legacy `.eslintrc*` or `.eslintignore`.

A tool SHALL be left out when any of its root config or ignore files already contains `.taskless` as a path, or for black the escaped form `\.taskless`. Black's escaped entry SHALL NOT count as another tool's. `init` SHALL NOT write any of these files.

The batch install SHALL print the entries above the uncommitted-install notice, and the onboarding trailer SHALL stay the final line. Under `--json` the envelope SHALL carry them as `ignores`, always present and empty when none is needed, and stdout SHALL remain the envelope alone.

#### Scenario: A detected formatter and linter are named

- **WHEN** a user runs `taskless init` with `.claude/` selected in a project that has a `.prettierrc` and an `eslint.config.js`
- **THEN** `init` SHALL print `.taskless/` and `.claude/skills/taskless/` for `.prettierignore`
- **AND** SHALL print `{ ignores: [".taskless/"] }` for `eslint.config.js`

#### Scenario: A tool that already ignores Taskless is left out

- **WHEN** the project's `.prettierignore` already contains `.taskless/`
- **THEN** `init` SHALL NOT name prettier

#### Scenario: Another tool's entry in a shared file does not count

- **WHEN** `pyproject.toml` excludes `.taskless` under `[tool.ruff]` and configures `[tool.black]` without it
- **THEN** `init` SHALL name black and SHALL NOT name ruff

#### Scenario: Black's entry does not count as ruff's

- **WHEN** `pyproject.toml` excludes `\.taskless` under `[tool.black]` and configures `[tool.ruff]` without it
- **THEN** `init` SHALL name ruff and SHALL NOT name black

#### Scenario: A legacy ESLint config is pointed at .eslintignore

- **WHEN** the project's only ESLint config is `.eslintrc.json`
- **THEN** `init` SHALL print `.taskless/` for `.eslintignore`

#### Scenario: The envelope carries the entries

- **WHEN** a user runs `taskless init --json` in a project with a detected prettier
- **THEN** the envelope's `ignores` SHALL hold a `prettier` entry with the patterns to add

#### Scenario: No detected tool is silent

- **WHEN** a user runs `taskless init` in a project with no detected formatter or linter
- **THEN** no ignore entries SHALL be printed
- **AND** the envelope's `ignores` SHALL be empty
