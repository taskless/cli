## Why

When a newer CLI is published, Taskless says so and gives the command to upgrade, but not what changed. An agent cannot tell the user whether the upgrade has breaking changes without finding the changelog. CLI survey feedback asked for it (#774).

## What Changes

- `agent ok` lists what the newer CLI changes, after everything it already prints: breaking changes first, then a few others, then a link to the full notes.
- `check` adds one sentence to its out-of-date notice: how many breaking changes are listed, and that `agent ok` says what changed.
- The list is read from a `tasklessChanges` field in the newer version's npm manifest, with one entry per release, so skipped releases are covered.
- `pnpm bump` writes that field from the CHANGELOG. A changeset marks a breaking change with a paragraph that opens `**Breaking:**`. This is a reviewed convention, not a check that fails.
- With no usable digest, both commands print exactly what they print today.
- Delivery shape: **single PR**. One reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-agent`: the `ok` topic lists what a newer CLI changes.
- `cli-check`: the out-of-date notice counts breaking changes.
- `infrastructure`: `pnpm bump` publishes the release digest.

## Impact

- `packages/cli/src/install/release-changes.ts` (new), `freshness.ts`, `commands/agent.ts`, `commands/check.ts`, `prompts/recipes.ts`, two scripts, `packages/cli/package.json`, `AGENTS.md`, and tests.
- One more npm request per local run, only when an upgrade is available, within the existing one-second budget.
