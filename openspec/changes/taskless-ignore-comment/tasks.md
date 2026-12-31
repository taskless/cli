Each task is checked off in the layer of the stack that does it.

## 1. Settle the design

- [x] 1.1 Record the maintainer's answer to each open question in `design.md`, and change the specs where an answer differs from the recommendation

## 2. Find the comments

- [x] 2.1 Add `rules/ignore-comments.ts`: parse a directive into its form, ids and reason, and work out the line it covers
- [x] 2.2 List comment nodes with one ast-grep scan, with each language's comment kinds pinned by a test
- [x] 2.3 Read Markdown inline comments, and the per-extension fallback for files ast-grep does not parse

## 3. Apply them

- [ ] 3.1 Filter in `scanProject` after the engines, and recompute the exit code
- [ ] 3.2 Report unused, unknown and empty directives as hints, only for rules that ran
- [ ] 3.3 Add `suppressed` to the `check --json` schema, and the notice
- [ ] 3.4 Filter runtime findings by the file and line they name, reading files outside the scan's targets
- [ ] 3.5 Build `suppressed` for the run report, and hold it back until the service accepts it on `POST /cli/api/v2/runs`
- [ ] 3.6 Leave the hints out of the `report` counts

## 4. Tests and docs

- [ ] 4.1 Extend `suppression-forms.test.ts` with the Taskless forms for each engine and file type
- [ ] 4.2 Test `--rule`, `--diff --changes-only`, `--summary`, a runtime finding in another file, a crashed runtime rule, a failed engine and the run report body
- [ ] 4.3 Update the `check`, `create-sg-rule`, `create-vale-rule`, `ci` and `hooks` recipes and the README

## 5. Changeset and verification

- [x] 5.1 Add the `patch` changeset
- [ ] 5.2 Run `pnpm typecheck`, `pnpm lint` and `pnpm test`
- [ ] 5.3 Archive the change
