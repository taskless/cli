## REMOVED Requirements

### Requirement: CLI accepts global --anonymous flag with per-command behavior

**Reason**: Renamed to `--local`, which names the mode the flag selects. Replaced by "CLI accepts global --local flag with --anonymous as its alias".

**Migration**: None needed. `--anonymous` keeps working as an alias of `--local`; new scripts and docs should use `--local`.

## ADDED Requirements

### Requirement: CLI accepts global --local flag with --anonymous as its alias

The CLI SHALL accept a top-level boolean flag `--local` on every subcommand. The flag's behavior SHALL vary by command:

- `rule create`, `rule improve`: switch to local-only flow (no API calls); SHALL be the only way to reach the local-only path
- `rule delete`, `rule verify`, `rule meta`, `check`, `auth logout`, `init`, `update`: accepted as no-op; SHALL succeed without changing behavior
- `info`: skip the API/auth probe; report local state only (CLI version, skills installed, no auth call)
- `auth login`: SHALL exit with code 1 and an error message stating "auth commands cannot run in local mode"

The CLI SHALL also accept `--anonymous`, the flag's original name, as an alias of `--local` on every subcommand that accepts `--local`. Passing either spelling, or both, SHALL select exactly the same behavior. Wherever a requirement in any capability names `--anonymous`, it SHALL apply identically when `--local` is passed.

Text the CLI prints that names the flag (notices, errors, pointers to a recipe, the `agent` topic index) SHALL name `--local`, whichever spelling was passed. `--help` SHALL list both flags, and SHALL NOT render the alias with a single dash.

The `info --json` `authState` value for a skipped probe SHALL remain `"anonymous"`, since it is a machine contract and not a flag name.

The flag SHALL be recognized whether placed before or after positional arguments (per `citty` parsing).

#### Scenario: --local on rule create switches to local flow

- **WHEN** a user runs `taskless rule create --from req.json --local`
- **THEN** the CLI SHALL execute the local-only branch (no API calls)
- **AND** SHALL produce the same output shape as the API-backed branch

#### Scenario: --local on check is a no-op

- **WHEN** a user runs `taskless check --local`
- **THEN** the CLI SHALL execute identically to `taskless check` (no warning, no error)

#### Scenario: --local on info skips API probe

- **WHEN** a user runs `taskless info --local`
- **THEN** the CLI SHALL report local state only (CLI version, installed skills, scaffold version)
- **AND** SHALL NOT make any HTTP request to verify auth state

#### Scenario: --local on auth login is rejected

- **WHEN** a user runs `taskless auth login --local`
- **THEN** the CLI SHALL exit with code 1
- **AND** SHALL print an error message stating "auth commands cannot run in local mode"

#### Scenario: --anonymous still selects local mode

- **WHEN** a user runs any subcommand with `--anonymous` in place of `--local`
- **THEN** the CLI SHALL behave exactly as it does with `--local`

#### Scenario: Printed text names --local

- **WHEN** a user runs `taskless rule improve --anonymous`
- **THEN** the pointer the CLI prints SHALL name `agent improve-rule --local`
