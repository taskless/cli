## Why

Issue #732: a project that runs only local static rules uses `check --anonymous` on purpose, and every run prints `Notice: Rules were not verified: --anonymous was set. ... Run check without --anonymous to verify them.` For that project the notice describes the expected state and asks them to undo a choice they made deliberately. It lands in every local and CI log, reads like a warning, and nothing turns it off.

`--anonymous` is already the explicit statement "do not verify". Repeating it back on every run carries no information, except when it has a consequence the person may not have noticed: runtime rules that did not run.

## What Changes

- `check --anonymous` in a project with no runtime rules emits no not-verified notice. Static rules still run unverified, exactly as before.
- `check --anonymous` in a project with runtime rules keeps the notice, since those rules were skipped and the notice is what says so.
- Every other unverified cause (no token, no repository URL, a reconcile that cannot complete) is unchanged: those runs did not ask to skip verification, so the notice still names the fix.

No new flag or `taskless.json` setting: the flag already records the choice.

Not breaking. The bump is `patch`.

## Delivery shape

**Single PR.** One branch in `planCheck`, its tests, and the spec delta land together with the archive.

## Impact

- `packages/cli/src/rules/plan-check.ts`
- `packages/cli/test/runtime-check.test.ts`
- `openspec/specs/cli-check/spec.md`
