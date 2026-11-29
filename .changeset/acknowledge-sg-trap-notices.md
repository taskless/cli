---
"@taskless/cli": patch
---

`validate` trap notices can now be acknowledged per rule. Each ast-grep authoring-trap notice has a stable id (`ellipsis-before-comma`, `comma-before-ellipsis`, `sibling-without-stopby`, `descent-without-stopby`, `awaited-generic-callee`), and a rule that lists one under `metadata.taskless.acknowledge` stops drawing that notice while every other notice on it still prints. `validate --json` and `verify --json` report what was silenced in a new, always-present `acknowledged` array, and an unknown id draws a notice of its own. The `create-sg-rule` and `validate-rule` recipes document the ids and when to acknowledge one.
