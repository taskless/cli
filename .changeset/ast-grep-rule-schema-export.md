---
"@taskless/cli": patch
---

Publish the ast-grep rule JSON Schema as `@taskless/cli/ast-grep-rule-schema`, importable from a Worker. `astGrepRuleJsonSchema` is the schema `validate` applies, with the `sg-regex-needs-kind` constraint as `if`/`then`; `upstreamAstGrepRuleJsonSchema` is ast-grep's own schema verbatim, for tooling that cannot read `if`/`then`, and `findRegexWithoutKind` checks the constraint it drops. `withTasklessConstraints` adds the constraints to a schema, and `AST_GREP_VERSION` names the ast-grep release both come from.
