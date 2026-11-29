## 1. Messages

- [x] 1.1 Add `wizardBlocker`, `nonInteractivePreamble`, and `getWizardHint` to `packages/cli/src/util/interactive.ts`, and express `shouldLaunchWizard` through `wizardBlocker`.
- [x] 1.2 Print the preamble from `nonInteractivePreamble` in the bare invocation path of `packages/cli/src/index.ts`.
- [x] 1.3 Print `getWizardHint` from `init` when the wizard could have run, above the telemetry notice.

## 2. Tests and checks

- [x] 2.1 Unit-test the blocker, preamble, and hint; assert a spawned bare run under `CI=true` names CI; assert a spawned `init` prints no hint.
- [x] 2.2 Run `pnpm typecheck`, `pnpm lint`, and the test suite; add a patch changeset.
