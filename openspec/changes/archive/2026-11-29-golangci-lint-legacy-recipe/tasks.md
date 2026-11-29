## 1. Implementation

- [x] 1.1 Reproduce #712 with the built CLI against the issue's repository, and confirm the `golangci-lint` catalog entry exists in v0.13.7 and HEAD.
- [x] 1.2 Confirm the recipe's golangci-lint claims against golangci-lint's documentation.
- [x] 1.3 Add `packages/cli/src/agent/create-legacy-rule.golangci-lint.md`.
- [x] 1.4 Add the golangci-lint entry to `LEGACY_LINTER_GUIDE` in `packages/cli/src/prompts/recipes.ts`.
- [x] 1.5 Add tests: each config spelling, v2 and v1 configs, a Go repository with no config, the `route` paragraph, and the recipe's catch-all order.
- [x] 1.6 Add a `patch` changeset.

## 2. Spec

- [x] 2.1 Write both deltas, restating each requirement in full with every existing scenario.
- [x] 2.2 `pnpm openspec validate --strict`, the dry-run archive scenario check, then archive.

## 3. Verification

- [x] 3.1 `pnpm typecheck`, `pnpm lint`, and the CLI test suite pass.
