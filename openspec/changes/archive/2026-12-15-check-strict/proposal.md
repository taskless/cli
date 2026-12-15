## Why

A logged-out `check` skips runtime rules, says so, and exits 0. That default is right for a project that runs only static rules in CI, but a pipeline that depends on its runtime rules has no way to fail when they did not run: a missing or empty `TASKLESS_TOKEN` secret passes every build. The only workaround is to parse `skipped` out of `--json`.

## What Changes

- `check --strict` exits 1 when a rule the run was asked to run did not run: a skipped runtime rule, whatever the reason, or Vale rules when Vale is not available on the machine.
- Each is named with its cause on stderr and in `failures` under `--json`. `skipped` and `notices` are unchanged.
- With `--rule`, only the named rules count.
- Static rules that ran without verification do not fail a strict run: they ran.

A Taskless outage fails a strict run. That is what the flag asks for, and the reason it is not the default.

Not breaking: without the flag nothing changes. The bump is `patch`.

## Delivery shape

**Single PR.** One flag, its tests, the recipes, and the spec delta land together with the archive.

## Impact

- `packages/cli/src/commands/check.ts`, `packages/cli/src/rules/strict.ts`, `packages/cli/src/rules/dispatch.ts`
- `packages/cli/src/agent/check.md`, `packages/cli/src/agent/ci.md`, `packages/cli/README.md`
- `openspec/specs/cli-check/spec.md`
