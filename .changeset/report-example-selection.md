---
"@taskless/cli": patch
---

`taskless report` no longer publishes a file a rule's scope excludes as the example of what the rule accepts. A `pass/` case that shows an exclusion holds an offending file beside a clean one, and the report could show the offending one. It now takes only files the rule reads, and prefers an ordinary case over one that shows an exclusion.

The draft names the case each example came from, in `tests.examples`. To publish another, name it in the facts file: `"examples": { "pass": "<case>" }` on the rule's entry, and `"fail"` the same way.
