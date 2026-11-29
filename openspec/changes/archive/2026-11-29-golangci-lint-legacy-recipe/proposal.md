## Why

taskless/cli#712 reports that `detect --json` found no linter in a Go repository configured with golangci-lint v2, so the legacy ladder was skipped and had to be re-derived by hand. The detection half does not reproduce: `LINTER_SIGNALS` has carried a `golangci-lint` entry (all four config spellings, the `go.mod` dependency, and the `golangci-lint` invocation) since v0.10.0, and both v0.13.7 and HEAD report it for the issue's exact repository.

What does reproduce is the second half. `route` names golangci-lint only on its "also detected, with no guide of their own" line and sends the agent to the generic `create-legacy-rule` recipe, which names catch-all rules for ESLint, Ruff, Biome and pylint, and none for Go. An agent following it has to work out for itself that `forbidigo` and `depguard` are golangci-lint's catch-alls, and that settings live in different places in a v1 and a v2 config. That is the "re-derived by hand" in the report.

## What Changes

- A `create-legacy-rule.golangci-lint.md` recipe: check `forbidigo` and `depguard` first, then find a bundled linter with `golangci-lint help linters`, confirm with `golangci-lint linters`, write settings in the config's own version (`linters.settings` for v2, `linters-settings` for v1) without migrating it, and verify with `golangci-lint config verify`. `detect` counts no golangci-lint custom rules, so the recipe never authors a `ruleguard` rule or a module plugin.
- A golangci-lint paragraph in `route`'s per-linter passage, naming both catch-alls.
- Detection tests for each config spelling, for the issue's v2 config and its v1 form, and for a Go repository with no golangci-lint config.

Every claim in the recipe was checked against golangci-lint's own documentation (configuration file, CLI, linter settings, migration guide). Two corrected an assumption: `forbidigo` has a default pattern list, and `depguard` with no rules allows only the standard library, so the recipe says neither is a no-op when left unconfigured.

Nothing here is **BREAKING**. Pre-1.0, a new recipe variant is a `patch`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-legacy-rule-recipes`: "Legacy recipes use what a tool ships before anything is written" gains the golangci-lint check and two scenarios.
- `cli-rule-routing`: "Route describes each detected linter" gains a scenario for the golangci-lint paragraph.

## Impact

- `packages/cli/src/agent/create-legacy-rule.golangci-lint.md`: new.
- `packages/cli/src/prompts/recipes.ts`: one `LEGACY_LINTER_GUIDE` entry.
- `packages/cli/test/{detect,prompts,legacy-ladder,agent-extensions}.test.ts`: new cases.
- `packages/cli/src/detect/scan.ts`: untouched; the catalog entry already existed.

## Delivery shape

**Single PR.** One recipe, one paragraph, their tests, the spec deltas and the archive fit one reviewable diff.
