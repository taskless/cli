## Why

In YAML, ` #` starts a comment after an unquoted value. A rule message such as `Do not add #private fields here` loads as `Do not add`, `check` prints that, and both `validate` and `verify` pass, so nothing tells the author. Found through CLI survey feedback (#769).

## What Changes

- `validate` prints a notice when an unquoted `message` or `note` of an `sg` rule, or `message` or `description` of a `vale` rule, is followed by a comment on the same line. It names what was kept and what was dropped, and says to quote the value.
- `verify` carries that notice for both engines, along with every other notice `validate` has about a `vale` rule, which it used to drop.
- `create-sg-rule` says when to quote a message, and `validate-rule` lists the notice.
- Delivery shape: **single PR**. The whole change is one small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-rule-validation`: a new requirement for the notice.

## Impact

- `packages/cli/src/rules/dropped-text.ts`, `verify.ts` and `inspect.ts`, the `create-sg-rule` and `validate-rule` recipes, and their tests.
- No rule that validates today stops validating, and the exit code is unchanged.
