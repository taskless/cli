---
"@taskless/cli": patch
---

The agent recipes now say how to suppress one finding. `taskless agent check --section=suppressing-a-finding` gives the comment, where it has to go, and the file types where none works. `--section=engine-directives` covers `ast-grep-ignore` and the `vale <id>.<id> = NO` / `= YES` pair, which keep working. `create-sg-rule`, `create-vale-rule`, `create-runtime-rule`, `ci` and `hooks` name the comment at the point where a finding comes up.

The `hooks` recipe also covers `check --diff --changes-only`, for a repository whose files already hold many findings, and what it misses.
