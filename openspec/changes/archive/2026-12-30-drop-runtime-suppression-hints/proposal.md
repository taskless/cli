## Why

ast-grep answers an `ast-grep-ignore` comment that suppresses nothing with a hint of its own, under the built-in id `unused-suppression`. A runtime rule's narrow loads only that rule's captures, so a comment written for any other rule draws the hint, and the harness passed it to `check.ts` as a match. A check that does not branch on `match.rule` then reported a finding on the comment. Found while measuring suppression for #772.

## What Changes

- The narrow drops ast-grep's `unused-suppression` hints, for `anchor` and `broad` captures, before it gates on matches.
- A capture rule a user named `unused-suppression` keeps its matches.
- Delivery shape: **single PR**. The whole change is one small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-runtime-rule-execution`: a new requirement that ast-grep's own hints are not matches.

## Impact

- `packages/cli/src/rules/runtime/narrow.ts`, and `packages/cli/src/report/findings.ts`, whose test for the hint moves to `packages/cli/src/rules/unused-suppression.ts` so both use it.
- A rule whose only "match" was a hint no longer invokes its `check.ts`.
