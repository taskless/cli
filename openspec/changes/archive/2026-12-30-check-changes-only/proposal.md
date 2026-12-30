## Why

`check --diff` reports every finding in a changed file. Editing one line of a file with many existing findings prints all of them again, so a new finding is easy to miss. CLI survey feedback asked for findings on changed lines only (#773).

## What Changes

- `check --diff --changes-only` reports only findings that overlap a line the diff added or modified. Changed files are still scanned whole, so rules see their full context.
- The exit code, `results` and `summary` follow the reported findings. A notice counts what was left out, and human output says "on changed lines", so a clean result is not read as a clean file.
- `--changes-only` without `--diff` is refused with `INVALID_INPUT`, and so is a combined (merge) diff, whose line numbers are not read.
- The `check` and `ci` recipes document the flag and what it misses.
- `--diff` alone is unchanged. This reverses the earlier decision, in `check-diff-scope`, not to offer a changed-lines mode.
- Delivery shape: **single PR**. One reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-check`: adds `--changes-only`, and drops the clause forbidding such a mode.
- `cli-agent`: the `check` and `ci` recipes document it.

## Impact

- `packages/cli/src/util/unified-diff.ts`, `packages/cli/src/rules/changed-lines.ts` (new), `packages/cli/src/commands/check.ts`, `packages/cli/src/util/format.ts`, the finding mappers, two recipes, the README, and tests.
