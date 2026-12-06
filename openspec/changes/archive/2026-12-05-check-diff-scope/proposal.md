## Why

`check` can already scan a list of files, but a caller has to build that list with `$(git diff --name-only ...)`, which splits filenames on whitespace, turns an empty list into a full scan unless guarded, and passes every path as an explicit request. Explicit paths skip the whole-project exclusions, so a diff that touches `.taskless/` scans the rules' own `tests/fail/` fixtures. Measured on this repository: the files of `sg/no-eval` and `vale/no-em-dashes`, passed the way the CI recipe passes a diff, report 6 errors and exit 1, every one from a fixture written to fail. That is exactly the diff a Taskless upkeep PR produces (it adds a rule and nothing else), so the repository's own diff-scoped check goes red on the rule being added.

Three callers need "check what this change touches": a pre-commit hook over staged files, CI that judges incoming code, and the upkeep PRs. All three already hold a unified diff, or can produce one with a single command, so `check` should read one.

## What Changes

- `check --diff` reads a unified diff from stdin and checks every file the diff adds or modifies, **whole file**. Findings anywhere in a changed file are reported, including ones on lines the diff did not touch: a changed file must be clean to pass. There is no changed-lines mode, by decision: a narrowed result would report a file as clean when it is not.
- `check --diff=<file>` reads the diff from a file instead. The value is taken only from the `=` form, the way git spells its optional-value flags (`--color[=<when>]`), so `check --diff src/a.ts` is never read as a diff file.
- The CLI never runs git. The diff is plain text the caller supplies, so any tool that emits a unified diff with `a/`/`b/` prefixes works (git, jj, Mercurial, `gh pr diff`, a diff the Taskless service fetched from GitHub).
- Paths from a diff are chosen by the CLI rather than named by the caller, so the whole-project exclusions apply: paths under `.taskless/` and `.git/` are not checked, and are named in a notice.
- An empty diff exits 0 with a notice and checks nothing. Non-empty input that names no file is refused with `INVALID_INPUT` rather than reported clean. `--diff` with stdin attached to a terminal is refused rather than waiting for input. `--diff` combined with positional paths is refused.
- The `ci` and `hooks` recipes pipe a canonical diff command into `check --diff` (`git diff --no-ext-diff --no-color --relative ...`) instead of expanding a file list into the command line.
- Positional paths are unchanged: a path the caller names is still checked as named.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-check`: adds diff-scoped checking (`--diff[=<file>]`), its input errors, and the exclusions a diff-derived file list is subject to.
- `cli-agent`: the `ci` recipe's diff scan becomes a piped `check --diff`; the `hooks` recipe gains the piped form for hook tools that do not supply a file list themselves.

## Delivery shape

**Single PR.** The parser, the flags, the recipes, and their tests are one reviewable diff, well under the stacking threshold, and none of it is correct without the rest: the recipes name a flag that only exists with the CLI change.

## Impact

- `packages/cli/src/commands/check.ts`: one new flag; the diff-derived path list feeds the existing path classification and scan.
- A new unified-diff file-list parser under `packages/cli/src/util/` (no new dependency).
- `packages/cli/src/agent/ci.md`, `packages/cli/src/agent/hooks.md`: recipe text and examples; topic versions bump.
- Tests for the parser, the command's input handling, and the fixture-exclusion case above.
- A `patch` changeset (the package is `0.y.z`; this adds surface and changes nothing a consumer must react to).
