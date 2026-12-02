---
"@taskless/cli": patch
---

`init` now tells you which ignore entries your formatter and linters need for Taskless's files. A formatter used to rewrite the files `init` owns (`.taskless/bin/cli.mjs`, `taskless.json`, the skill file), and a type-aware linter failed on rule fixtures, until each was excluded by hand. For each of prettier, eslint, biome, oxlint, ruff and black that it detects, `init` prints the file to edit and a snippet in that tool's syntax, and `init --json` carries the same list as `ignores`. It never edits those files itself, and a tool whose config already mentions `.taskless` is not named again.
