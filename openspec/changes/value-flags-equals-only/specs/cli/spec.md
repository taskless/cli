## MODIFIED Requirements

### Requirement: CLI stub entry point

The CLI entry point SHALL use citty to define a main command with subcommand support and a global `--dir` argument, given as `--dir=<path>`, that sets the working directory, a global `--json` boolean argument for machine-readable output, and a global `--schema` boolean argument for printing JSON Schema definitions. When invoked with no arguments, the CLI SHALL display help text listing available subcommands. The CLI SHALL externalize Node.js built-in modules and bundle all other dependencies. The `check` subcommand, the `auth` subcommand group, the `rules` subcommand group, and the `agent` subcommand SHALL be registered alongside existing subcommands. The `update-engine` subcommand SHALL NOT be registered.

#### Scenario: Running the CLI with no arguments shows help

- **WHEN** the CLI is executed with no arguments
- **THEN** it SHALL print help text to stdout listing available subcommands including `agent`
- **AND** the help text SHALL NOT list `update-engine`

#### Scenario: Running the CLI with an unknown subcommand shows help

- **WHEN** the CLI is executed with an unrecognized subcommand
- **THEN** it SHALL print help text to stdout

#### Scenario: Update-engine subcommand is not registered

- **WHEN** a user runs `taskless update-engine`
- **THEN** the CLI SHALL print help text (unrecognized subcommand)

#### Scenario: Init subcommand remains unchanged

- **WHEN** a user runs `taskless init`
- **THEN** the CLI SHALL route to the init subcommand handler
- **AND** the init handler SHALL NOT perform scaffold updates

#### Scenario: Update alias is removed

- **WHEN** a user runs `taskless update`
- **THEN** the CLI SHALL NOT route to the init handler
- **AND** SHALL show help text (unrecognized subcommand)

#### Scenario: Global -d flag is accepted

- **WHEN** the CLI is executed with `--dir=/some/path`
- **THEN** the specified path SHALL be available to all subcommands as the resolved working directory

#### Scenario: Working directory defaults to process.cwd()

- **WHEN** the CLI is executed without the `--dir` flag
- **THEN** the working directory SHALL default to `process.cwd()`

#### Scenario: Global --json flag is accepted

- **WHEN** the CLI is executed with `--json`
- **THEN** the flag SHALL be available to all subcommands as `args.json`

#### Scenario: --json defaults to false

- **WHEN** a user runs a subcommand without `--json`
- **THEN** `args.json` SHALL be `false`

#### Scenario: Global --schema flag is accepted

- **WHEN** the CLI is executed with `--schema`
- **THEN** the flag SHALL be available to all subcommands as `args.schema`

#### Scenario: --schema defaults to false

- **WHEN** a user runs a subcommand without `--schema`
- **THEN** `args.schema` SHALL be `false`

#### Scenario: --schema is ignored by commands without --json support

- **WHEN** a user runs `taskless auth login --schema`
- **THEN** the CLI SHALL ignore the `--schema` flag and proceed normally

#### Scenario: Check subcommand is registered

- **WHEN** a user runs `taskless check`
- **THEN** the CLI SHALL route to the check subcommand handler

#### Scenario: Auth subcommand group is registered

- **WHEN** a user runs `taskless auth`
- **THEN** the CLI SHALL route to the auth subcommand group

#### Scenario: Rule subcommand group is registered

- **WHEN** a user runs `taskless rule`
- **THEN** the CLI SHALL route to the rule subcommand group

#### Scenario: Agent subcommand is registered

- **WHEN** a user runs `taskless agent`
- **THEN** the CLI SHALL route to the `agent` subcommand handler

### Requirement: Error output uses stable codes when --json is set

When any CLI command exits with an error AND `--json` was passed, the command SHALL output a JSON envelope with the shape:

```json
{
  "ok": false,
  "code": "<STABLE_CODE>",
  "message": "<human-readable message>"
}
```

The `code` field SHALL be drawn from a stable enum defined in `packages/cli/src/types/errors.ts`. The enum SHALL include at minimum: `AUTH_REQUIRED`, `NO_GITHUB_REMOTE`, `RULE_GENERATION_FAILED`, `RULE_NOT_FOUND`, `INVALID_INPUT`, `NETWORK_ERROR`. New codes MAY be added but existing codes SHALL NOT be renamed without a major version bump. Recipes reference these codes by name in their `## Errors` section, so stability is required.

#### Scenario: Auth-required error in JSON mode

- **WHEN** a user runs `taskless rule create --from=req.json --json` while logged out
- **THEN** stdout SHALL contain `{ "ok": false, "code": "AUTH_REQUIRED", "message": "..." }`
- **AND** the exit code SHALL be non-zero

#### Scenario: Error code stability is enforced by tests

- **WHEN** the test suite runs
- **THEN** there SHALL be tests verifying the exact `code` strings emitted for each error path
- **AND** renaming a code in the enum without updating both the implementation and the tests SHALL break the build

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

- **WHEN** a user runs `taskless rule create --from=req.json --local`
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

## ADDED Requirements

### Requirement: Value flags take their value only after =

Every flag that takes a value SHALL take it only within its own token, as `--flag=value`. A token that is exactly the name of a value-taking flag of the command being run, or of one of its parent commands, appearing before the `--` end-of-options marker, SHALL be refused with `INVALID_INPUT` before the command runs, with a message naming the `--flag=<value>` spelling. This SHALL hold whether or not a token follows the flag. The set of value-taking flags SHALL be read from the command definitions, so a flag declared later is covered without a separate list.

No flag SHALL consume the token after it. A token beginning with `-` SHALL be a flag and any other token SHALL be a positional argument, and every token after `--` SHALL be a positional argument.

The short flag `-d` SHALL NOT exist. A `-d` token before `--` SHALL be refused with `INVALID_INPUT` naming `--dir=<path>`. No other short flag SHALL take a value.

`--help` and `--version` SHALL be answered before this check, so `taskless check --rule --help` prints usage.

#### Scenario: The space spelling is refused with the fix

- **WHEN** a user runs `taskless check --rule no-eval`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT`
- **AND** the message SHALL name `--rule=<value>`
- **AND** nothing SHALL be scanned

#### Scenario: The = spelling runs

- **WHEN** a user runs `taskless check --rule=no-eval`
- **THEN** the check SHALL run only the rule `no-eval`

#### Scenario: A parent's value flag is covered

- **WHEN** a user runs `taskless --dir /tmp/project check`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming `--dir=<value>`
- **AND** SHALL NOT try to run a command named `/tmp/project`

#### Scenario: -d is refused

- **WHEN** a user runs `taskless check -d .`
- **THEN** the CLI SHALL exit 1 with `INVALID_INPUT` naming `--dir=<path>`

#### Scenario: A value beginning with - is carried in its token

- **WHEN** a user runs `taskless check --rule=-odd-id`
- **THEN** `-odd-id` SHALL be read as the value of `--rule`

#### Scenario: Under --json the refusal is an envelope

- **WHEN** a user runs `taskless check --json --rule no-eval`
- **THEN** stdout SHALL hold one error envelope with code `INVALID_INPUT`

#### Scenario: Help still answers

- **WHEN** a user runs `taskless check --rule --help`
- **THEN** the CLI SHALL print the usage for `check` and exit 0
