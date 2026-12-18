---
"@taskless/cli": patch
---

Update the bundled ast-grep to 0.51.4 (from 0.51.3). Only `Markdown` rules report differently. A heading pattern such as `# $T` now reports just the `#` and binds nothing to `$T`. An inline pattern such as `[$T]($U)`, which used to match nothing, now matches any line with the same punctuation in the same order, whether or not it holds a link. `taskless agent update` names both, and `taskless agent create-sg-rule` gives a kind-based heading rule that reports the whole heading.
