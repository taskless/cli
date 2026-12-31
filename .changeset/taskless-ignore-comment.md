---
"@taskless/cli": patch
---

`check` now reads one comment that ignores a finding, whichever engine its rule uses: `// taskless-ignore: <rule-id>`, in the file's own comment syntax. It covers its own line, or the comments and line of code directly below it. `taskless-ignore-file: <rule-id>` covers the whole file. A rule id is required, several are separated by commas, and a reason can follow `--`.

It works for ast-grep, Vale and runtime rules, including where the engines' own comments do not: above a JSX element, in Markdown for an ast-grep rule, and in code comments for a Vale rule. A run that ignored something prints how many findings, and `check --json` lists them in `suppressed`. A comment that ignores nothing is reported as an `unused-suppression` hint, which never fails a run. `ast-grep-ignore` and the Vale pair keep working.
