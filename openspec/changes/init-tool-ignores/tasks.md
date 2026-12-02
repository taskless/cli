## 1. Ignore entries

- [x] 1.1 Add `packages/cli/src/install/tool-ignores.ts`: the entries each detected formatter and linter still needs, and their human rendering.
- [x] 1.2 Print them from batch `init` above the commit notice and from the wizard before its commit offer; add `ignores` to the `init --json` envelope.
- [x] 1.3 Describe `ignores` and the offer to apply it in `packages/cli/src/agent/init.md`.

## 2. Tests and checks

- [x] 2.1 Test detection, the already-handled skip (including ruff's entry not counting for black), the printed notice, and the envelope field.
- [x] 2.2 Run `pnpm typecheck`, `pnpm lint`, and the test suite; add a patch changeset.
