## 1. Parsing and enforcement

- [x] 1.1 Simplify `splitRawArguments` so no flag consumes the next token and every `--flag=value` token records a value; delete `joinDirectoryValues` and `DIR_FLAGS`; make `resolveCwd` read only `--dir=`; verify with the argv unit tests rewritten for the new rule
- [x] 1.2 Add the pre-dispatch gate in `src/index.ts`: resolve the command chain from the positionals, collect `type: "string"` args from each command in it, and refuse a bare `--<name>` or `-d` before `--` with `INVALID_INPUT` (envelope under `--json`), after the help/version intercept; verify with tests for each scenario of "Value flags take their value only after ="
- [x] 1.3 Remove `alias: "d"` from every command and drop `check`'s `VALUE_FLAGS`/`OPTIONAL_VALUE_FLAGS`; verify `pnpm typecheck` and that `check --rule=a --rule=b` still runs both rules

## 2. Callers in this repository

- [x] 2.1 Rewrite every value flag in CLI messages, recipes, `skills/taskless/SKILL.md`, both READMEs and `.github/workflows/reference-corpus.yml` to the `=` spelling; verify a grep for a space-form value flag over `packages/cli/src`, `skills/` and the READMEs returns nothing, and the recipe tests pass
- [x] 2.2 Rewrite every test invocation to the `=` spelling, including the fixture helper that reads `-d`; verify the full suite passes

## 3. Release

- [x] 3.1 Grow the stack's changeset to `minor`, stating what callers must change; run `pnpm typecheck`, `pnpm lint` and the full suite, all passing
