## ADDED Requirements

### Requirement: Init in a terminal names the command that opens the wizard

When `taskless init` completes without `--json` and both stdout and stdin are TTYs and `CI` is not `true` or `1`, the output SHALL include one line saying that `init` installs without asking and naming the bare invocation, with the CLI's launcher-aware prefix, as the command that opens the interactive wizard. The line SHALL be printed before the telemetry notice, so that the uncommitted-install notice and the onboarding trailer keep their places at the end of the output. When any of those conditions fails, the line SHALL NOT be printed.

#### Scenario: Init from a terminal points at the wizard

- **WHEN** a user runs `taskless init` with both streams on a TTY and `CI` unset
- **THEN** the output SHALL include a line naming the bare invocation as the way to open the wizard
- **AND** the onboarding trailer SHALL still end the output

#### Scenario: Init from an agent or script does not

- **WHEN** `taskless init` runs with stdout or stdin not a TTY, or with `CI` set to `true` or `1`, or with `--json`
- **THEN** the output SHALL NOT include the wizard line

### Requirement: The non-interactive preamble says why the wizard did not start

When a bare invocation does not launch the wizard, the first line of its preamble SHALL be `Taskless CLI — non-interactive context detected.` in every case. When `CI` is `true` or `1`, the preamble SHALL say that the wizard does not start while `CI` is set, naming its value, and SHALL NOT tell the user to run from a terminal. Otherwise the preamble SHALL tell the user to run from a terminal for an interactive install.

#### Scenario: CI set in a terminal

- **WHEN** `taskless` is invoked with no subcommand, both streams on a TTY, and `CI=true`
- **THEN** the preamble SHALL say the wizard does not start while `CI=true` is set
- **AND** SHALL NOT say to run from a terminal

#### Scenario: Piped without CI

- **WHEN** `taskless` is invoked with no subcommand, stdout not a TTY, and `CI` unset
- **THEN** the preamble SHALL say to run from a terminal for an interactive install
