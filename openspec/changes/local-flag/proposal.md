## Why

Issue #732 follow-up. `--anonymous` reads as a statement about identity, but what the flag actually selects is a mode: run on this machine, with no Taskless API call, no auth lookup and no verification. A project that chooses to run only local static rules is not trying to be anonymous, it is running locally. `--local` says that.

## What Changes

- Every subcommand that accepted `--anonymous` now accepts `--local` with the same per-command behavior. `--local` is the documented name.
- `--anonymous` stays as an alias of `--local`, so existing scripts, CI configs, git hooks and recipes installed by earlier versions keep working unchanged. `--help` lists both, the alias described as `--local`'s original name.
- Text the CLI prints names `--local`: the `check` not-verified notice (`` `--local` was set ``, remedy "run `check` without `--local`"), the `auth login` rejection ("auth commands cannot run in local mode (--local)"), the `rule improve` pointer (`agent improve-rule --local`), `info`'s auth line, and the `agent` topic index.
- The recipes and the Taskless skill use `--local`. The skill notes that `--anonymous` still works.

Unchanged: `info --json` still reports `authState: "anonymous"` when the probe was skipped, since that value is a machine contract a consumer may match on. The `@taskless/cli/prompts` option `anonymous` and the `<topic>.anonymous.md` variant filename are likewise unchanged. They are not user-facing and renaming them would break the export for nothing.

Requirements elsewhere in the specs that name `--anonymous` stay as they are. The new `cli` requirement makes the two spellings equivalent everywhere, so those requirements hold for `--local` without restating each of them.

Not breaking: `0.y.z`, nothing is removed. The bump is `patch`.

## Delivery shape

**Single PR.** A shared flag definition, its use in each command, the text and recipe updates, the tests and this spec delta are one reviewable change.

## Impact

- `packages/cli/src/util/local-flag.ts` (new), `packages/cli/src/commands/{agent,auth,check,info,init,rules}.ts`
- `packages/cli/src/rules/plan-check.ts`, `packages/cli/src/prompts/recipes.ts`, `packages/cli/src/schemas/info.ts`
- `packages/cli/src/agent/*.md`, `skills/taskless/SKILL.md`
- Tests: `local-flag.test.ts` (renamed from `anonymous-flag.test.ts`), `agent-extensions`, `error-envelope`, `runtime-check`, `prompts`
- Specs: `cli`, `cli-auth`, `cli-check`
