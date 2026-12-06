---
"@taskless/cli": patch
---

`check --diff` scopes a check to the files a unified diff changes. Pipe one in (`git diff --staged | taskless check --diff`), or name a file with `--diff=<file>`; the value only ever follows `=`, so `check --diff src/a.ts` reads `src/a.ts` as a path and refuses the pair. Every file the diff adds or modifies is checked whole, including lines it did not change. Deleted files are skipped, and files under `.taskless/` or `.git/` are never checked from a diff, so a change that only adds a rule no longer fails on the rule's own `tests/fail` fixtures. An empty diff exits 0 having checked nothing; input that is not a unified diff, a terminal on stdin, and a diff combined with paths are refused with `INVALID_INPUT`. The CLI runs no git: the `ci` and `hooks` recipes give the command that produces the diff (`git diff --no-ext-diff --no-color --relative ...`), replacing the `$(git diff --name-only ...)` expansion they used before.
