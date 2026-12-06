## MODIFIED Requirements

### Requirement: Init respects the global working directory flag

The `init` subcommand SHALL use the resolved working directory from the global `--dir` flag (or `process.cwd()` if not specified) as the target directory for tool detection and skill installation.

#### Scenario: Init uses custom directory

- **WHEN** a user runs `taskless init --dir=/path/to/repo`
- **THEN** tool detection and skill installation SHALL operate on `/path/to/repo`

#### Scenario: Init defaults to current directory

- **WHEN** a user runs `taskless init` without `--dir`
- **THEN** tool detection and skill installation SHALL operate on `process.cwd()`
