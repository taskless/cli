---
"@taskless/cli": patch
---

`taskless report` keeps its problem counts in a repository that has unused `ast-grep-ignore` comments. ast-grep answers such a comment with an `unused-suppression` hint of its own, including when the comment names a rule Taskless does not run, and one hint used to drop every count from the report. The hints are no longer counted or treated as an unknown rule.

When a report does have no counts, the summary printed after publishing now says so, and why when the reason is known, instead of leaving the line out.
