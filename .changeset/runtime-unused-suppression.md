---
"@taskless/cli": patch
---

An `ast-grep-ignore` comment meant for another rule no longer reaches a runtime rule's `check.ts` as a match. ast-grep answers such a comment with an `unused-suppression` hint of its own, and a check that did not branch on `match.rule` reported a finding on the comment.
