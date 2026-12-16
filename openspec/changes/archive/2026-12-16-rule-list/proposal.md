## Why

No command says which rules a project has. Agents guess `taskless rule list` when they take stock at the start of a session, and recipes tell them to list directories by hand. The answer is the first thing `rule improve`, `rule delete`, `validate` and `verify` need.

## What Changes

- `taskless rule list` prints each rule's id, engine and directory, offline. `--json` prints the same as data.
- The `rule`, `delete-rule` and `improve-rule` recipes name it, and the `rule` description in `--help` and the `agent` index names the actions in the group.
- Delivery shape: **single PR**. The whole change is one small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-rules`: adds `rule list`.

## Impact

- `packages/cli/src/commands/rules.ts`, `packages/cli/src/schemas/rules-list.ts`, three recipes (`rule` v6, `delete-rule` v7, `improve-rule` v15), the README, and a test.
