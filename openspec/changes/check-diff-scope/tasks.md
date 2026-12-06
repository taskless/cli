## 1. Diff parser

- [ ] 1.1 Add a unified-diff file-list parser under `packages/cli/src/util/` returning `{ paths, recognized }`: `+++` path with one component stripped, `diff --git` fallback for binary, mode-only and pure-rename entries, `/dev/null` deletions dropped, C-quoted paths unquoted, duplicates collapsed; verify with unit tests over fixture diffs from git (default `a/`/`b/`, mnemonic `i/`/`w/`, rename, binary, delete, quoted path) and a non-diff input that yields `recognized: false`

## 2. check --diff[=<file>]

- [ ] 2.0 Teach the shared argv scanner (`util/argv.ts`) a class of optional-value flags that take a value only from `--flag=value` and never consume the next token; verify with unit tests that `--diff x` leaves `x` positional and `--diff=x` yields the value
- [ ] 2.1 Add `--diff[=<file>]` to `check` (bare reads stdin, `=` form reads the file), read from raw argv through the scanner, and refuse: terminal stdin on the bare form, positional paths alongside either form, unreadable file, non-empty input with no file header; verify each refusal exits 1 with `INVALID_INPUT` in text and `--json`
- [ ] 2.2 Feed parsed paths through `classifyPaths`, then drop paths under `.taskless/` or `.git/` at any depth using the same directory list the whole-project walk excludes, and name them in one notice; verify a test where a diff adding a rule and its `tests/fail` fixture exits 0 with the notice, and a positional path to the same directory still reports findings
- [ ] 2.3 Empty input exits 0 with a "diff changed no files" notice and scans nothing; verify by test that no engine is spawned
- [ ] 2.4 End-to-end test: a temp git repo with a file holding a pre-existing violation far from the edited line, `git diff` piped to the built CLI with `--diff`, asserting the old finding is reported and the exit code is 1

## 3. Recipes

- [ ] 3.1 Update `packages/cli/src/agent/ci.md`: diff scan pipes `git diff --no-ext-diff --no-color --relative origin/<base>...HEAD` into `check --diff`, the GitHub Actions template and scan-patterns section follow, the empty-list guard and its explanation go; bump the topic version; verify recipe tests and the rendered template
- [ ] 3.2 Update `packages/cli/src/agent/hooks.md`: the husky / simple-git-hooks example pipes the staged diff into `check --diff`, the whitespace caveat is replaced by the working-tree caveat; bump the topic version; verify recipe tests
- [ ] 3.3 Update `packages/cli/src/agent/check.md` to document `--diff[=<file>]`, the exclusions, and the refusals, keeping the existing one-command-per-call path-list guidance for agents; verify recipe tests

## 4. Release and checks

- [ ] 4.1 Add a `patch` changeset describing `--diff[=<file>]`; run `pnpm typecheck`, `pnpm lint`, and the test suite, all passing
