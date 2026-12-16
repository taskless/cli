## ADDED Requirements

### Requirement: An unknown or missing command is a usage error

When the positional arguments name a command or subcommand the CLI does not have, or name a command group that does nothing without a subcommand, the CLI SHALL refuse with `INVALID_INPUT` and exit 1, and SHALL NOT report an internal error. The message SHALL name the commands that exist at the level that was reached, read from the command definitions. Without `--json`, the message SHALL go to stderr and the usage of the command that was reached SHALL go to stdout. The version-pin gate SHALL be answered before this check.

A word after a command that has no subcommands SHALL be read as that command's argument.

#### Scenario: An unknown subcommand names the ones that exist

- **WHEN** a user runs `taskless rule bogus`
- **THEN** the CLI SHALL exit 1 with a message naming `rule bogus` and the subcommands of `rule`
- **AND** stdout SHALL hold the usage for `rule`

#### Scenario: Under --json the refusal is an envelope

- **WHEN** a user runs `taskless rule bogus --json`
- **THEN** stdout SHALL hold one error envelope with code `INVALID_INPUT` and nothing else

#### Scenario: A command group without a command is refused

- **WHEN** a user runs `taskless rule`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming the subcommands of `rule`

#### Scenario: A command that runs on its own is unaffected

- **WHEN** a user runs `taskless auth`
- **THEN** the CLI SHALL print the authentication status

#### Scenario: Telemetry records a usage error

- **WHEN** an unknown command is refused and telemetry is enabled
- **THEN** `cli_error` SHALL carry the code `INVALID_INPUT`
