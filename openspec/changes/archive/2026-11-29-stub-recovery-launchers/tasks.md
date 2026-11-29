## 1. Stub

- [x] 1.1 Add `RECOVERY_LAUNCHERS` to `packages/cli/src/install/canonical.ts` and append it to the recovery line.
- [x] 1.2 Extend `stubPredatesRecovery` to treat a stub without that sentence as predating the current instruction.

## 2. Tests and checks

- [x] 2.1 Assert a new stub carries the sentence, and that a one-sentence stub is rewritten once and then left alone.
- [x] 2.2 Run `pnpm typecheck`, `pnpm lint`, and the test suite, including the nightly stub-recovery tests; add a patch changeset.
