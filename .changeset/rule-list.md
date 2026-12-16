---
"@taskless/cli": patch
---

`taskless rule list` prints the rules in a project: each rule's id, its engine, and its directory. With `--json` it prints `{ success, rules: [{ ruleId, engine, path }] }`, and `path` is what `validate` and `verify` take. It reads the disk only, so it needs no login or network. A project with no rules gets an empty list, and one whose `.taskless/` is older than the CLI is told to run `init`.
