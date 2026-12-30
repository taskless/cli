## 1. Implementation

- [x] 1.1 Keep each file's added line ranges in the diff parser, and detect combined hunks
- [x] 1.2 Split findings by changed lines, handling multi-line, whole-file and not-checked findings
- [x] 1.3 Add `--changes-only` to `check`: refusals, notice, exit code, summary, human output

## 2. Docs and tests

- [x] 2.1 Document the flag and its limit in the `check` and `ci` recipes and the README
- [x] 2.2 Test the parser, the split, and the built CLI

## 3. Changeset and verification

- [x] 3.1 Add the `patch` changeset
- [x] 3.2 Run `pnpm typecheck`, `pnpm lint`, and `pnpm test`
- [x] 3.3 Archive the change
