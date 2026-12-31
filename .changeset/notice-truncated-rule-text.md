---
"@taskless/cli": patch
---

`taskless validate` and `taskless verify` print a notice when YAML cuts a rule's message short. In an unquoted value ` #` starts a comment, so `message: Do not add #private fields` is reported as `Do not add`, and nothing used to say so. The notice shows what was kept and what was dropped. Quote the value to keep all of it. It covers `message` and `note` in ast-grep rules, and `message` and `description` in Vale rules. The rule still validates, and the exit code is unchanged.

`taskless verify` now also carries every other notice `validate` has about a Vale rule, such as a config key that is set twice. It used to drop them.
