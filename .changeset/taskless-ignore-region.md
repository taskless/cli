---
"@taskless/cli": patch
---

`check` can now ignore a rule over a run of lines: put `// taskless-ignore-start: <rule-id>` above it and `// taskless-ignore-end: <rule-id>` below it, in the file's own comment syntax. It works for ast-grep, Vale and runtime rules. Both comments need a rule id, several are separated by commas, and a reason can follow `--` on the start. Regions for different rules may overlap.

A start with no end ignores nothing, so a forgotten end never hides the rest of a file. It is reported as an `unused-suppression` hint, as are an end with no start and a pair that ignored nothing. A line that either comment shares with code stays reported. `taskless-ignore` and `taskless-ignore-file` work as before.
