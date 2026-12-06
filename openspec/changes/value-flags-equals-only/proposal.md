## Why

`check --diff` (the change below this one in the stack) takes its value only from `--diff=<file>`, because a flag whose value is optional cannot also take the next token without colliding with positional paths. Every other value flag still accepts both `--flag value` and `--flag=value`, so the CLI now has two spellings for "a flag with a value", and which one a flag accepts depends on whether its value is optional. One rule is easier to teach, to document in recipes, and to parse: a value always follows `=`.

The second spelling also costs real code. `-d <path>` before a subcommand is rewritten into `--dir=<path>` before citty sees it, because citty resolves subcommands from the first token that does not start with `-` and would otherwise run a command named after the path. The shared argv scanner has to be told, per command, which flags consume the next token, and a flag left off that list turns its value into a positional path: `check --rule no-eval` once looked for a file called `no-eval`, found none, and exited 0.

## What Changes

- **BREAKING** Every flag that takes a value takes it only as `--flag=value`. `--flag value` is refused with `INVALID_INPUT` naming the `=` spelling, before the command runs.
- **BREAKING** The `-d` alias for `--dir` is removed. `-d` is refused with `INVALID_INPUT` naming `--dir=<path>`. No other short flag takes a value.
- The argv scanner no longer consumes a token after any flag, and the `-d <path>` rewrite is removed.
- Recipes, the Taskless skill, READMEs, CLI messages, workflows and tests use the `=` spelling throughout.
- The changeset at the bottom of the stack becomes `minor` and says what a caller must change.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli`: adds the `=`-only rule for value flags and the removal of `-d`; the entry-point requirement drops the `-d` alias.
- `cli-check`, `cli-init`, `cli-ast`, `cli-detect`, `cli-onboard`, `cli-report`, `cli-rules`, `cli-agent`, `cli-runtime-rule-execution`, `cli-rule-reconciliation`, `cli-feedback-survey`, `cli-project-launcher`, `analytics`: requirements whose text or scenarios spell a value flag with a space, or name `-d`, are restated with the `=` spelling and `--dir`. Behavior is otherwise unchanged.

## Delivery shape

**Stacked, merging forward**, on top of `check-diff-scope` (#741). Both layers are green on their own. This layer depends on the optional-value handling that layer added to the argv scanner, and replaces it with the general rule. The single changeset lives at the bottom and is grown here to `minor`.

## Impact

- `packages/cli/src/util/argv.ts`, `src/index.ts`, `src/telemetry-run.ts`, `src/util/help.ts`, every command's `dir` arg, `src/commands/check.ts`.
- Recipes under `packages/cli/src/agent/`, `skills/taskless/SKILL.md`, both READMEs, `.github/workflows/reference-corpus.yml`.
- Tests: every CLI invocation that passes a value with a space.
- Callers outside this repository: the Taskless service and any user CI or hook configuration that passes `-d`, `--dir <path>`, `--rule <id>`, `--from <file>` and the like must switch to the `=` spelling. A refusal names the fix, so nothing fails silently.
