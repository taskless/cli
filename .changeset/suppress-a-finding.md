---
"@taskless/cli": patch
---

The agent recipes now say how to suppress one finding. `taskless agent check --section=suppressing-a-finding` gives the comment for each engine: `ast-grep-ignore: <rule-id>` for an ast-grep rule, and the `vale <id>.<id> = NO` / `= YES` pair for a Vale rule, with where each has to go and the file types where neither works. `create-sg-rule`, `ci` and `hooks` name the form at the point where a finding comes up. `check` behaves as before.

The `hooks` recipe also covers `check --diff --changes-only`, for a repository whose files already hold many findings, and what it misses.
