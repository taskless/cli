## Why

A command the CLI does not have is thrown by citty as its own error, and the entry point can only treat that as a crash. The caller sees ``Unknown command `bogus` `` and nothing else, `--json` gets no envelope, and telemetry records `INTERNAL_ERROR`. An agent that guesses a command learns neither that it guessed wrong nor what exists, so it guesses again in the next session. The standing spec already says an unknown subcommand prints help.

## What Changes

- An unknown command or subcommand, and a command group run with no command, is refused with `INVALID_INPUT` before citty dispatches. The message names the commands that exist, and the usage of the command that was reached is printed to stdout.
- Under `--json`, stdout holds one error envelope and no usage.
- The exit code stays 1. The version-pin gate still answers first.
- Delivery shape: **single PR**. The whole change is one small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli`: adds a requirement for how an unknown or missing command is refused.

## Impact

- `packages/cli/src/index.ts`, `packages/cli/src/util/help.ts`, `packages/cli/src/util/unknown-command.ts`, and a test.
- `cli_error` carries `INVALID_INPUT` for these runs instead of `INTERNAL_ERROR`. Event names and properties are unchanged.
- No command is added.
