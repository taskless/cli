## Why

The cloud rule generator renders `create-sg-rule`, `create-vale-rule` and `route` through slots and sections (`prompt-host-slots`). It cannot run a command, read a disk, log in or ask a user. With every slot filled, the prompts still told the model to run `<taskless-cli> ast`, read `.taskless/` paths, check `detect` output and ask the user (taskless/cli#756). The first round placed slots where the generator had named seams, and nothing checked that they covered the recipes.

## What Changes

- **A slot for every local-only passage.**
  - `create-sg-rule`: `you-are-here`, `goal`, `case-linters`, `check-many-rules`, `language-mistakes`, `detect-language-row`, `find-kind`, `detect-language-quirk`, `keyword-kind-workaround`, `local-notes`.
  - `create-vale-rule`: `you-are-here`, `upstream-styles`, `style-file`, `missing-converter`, `fixture-paths`, `fixture-scope`, `case-linters`, `check-real-file`, `corpus-pass`, `check-commands`, `check-many-rules`, `config-checks`.
  - `route`: `goal`, `state-evidence` (step 3), `engine-reach`, `legacy-ladder`, `destination-table` and `legacy-fallback` (step 4), `split-runtime` (5), `unknown-owner` (6), `language-spelling`, `workflow-language`, `trust-tier`, `legacy-tie`, `unclear-tie`, `engine-availability`, `ambiguous-engine`, `stay-local`.
- **Slots may nest**, so `case-linters` is one bullet inside `case-sources`, whose name and extent do not change.
- **`mechanics: false` no longer promises detection evidence** in the shared fixture passage. The linters bullet says what to do with the evidence where it was given, and what to do without it.
- **A completeness test** renders each recipe with every slot empty and fails on any local-only mention left.
- Two sentences in the default text change so that a slot can hold one and a host can keep the other: a line break in `create-sg-rule`'s keyword entry, and `validate` named without its launcher in `create-vale-rule`'s Patterns, as it is elsewhere in that recipe.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-knowledge-prompts`: slots nest, `mechanics: false` asserts no evidence outside the evidence steps, and every local-only passage is reachable by a host.

## Delivery shape

**Single PR.** The markers, the nesting they need and the test that proves them complete are one claim, in well under 1200 lines.

## Impact

- `packages/cli/src/prompts/slots.ts`, `recipes.ts`, `index.ts` (documentation only); the three recipes, plus `create-runtime-rule.md` and `improve-rule.anonymous.md`, which print the shared fixture passage from its three parts.
- `getRawInstructions` reports `FIXTURE_LINTERS` and `FIXTURE_VARIATION` beside `FIXTURE_SOURCES`, with a default for each.
- No slot or section is renamed or removed. Topic versions do not bump.
- The pending `prompt-host-slots` changeset is extended: both halves ship in one release.
