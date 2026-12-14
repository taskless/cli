---
"@taskless/cli": patch
---

The ast-grep rule schema now comes from one zod schema, generated from ast-grep's `rule.json` with every upgrade. `validate` parses with it, and the JSON Schemas `@taskless/cli/ast-grep-rule-schema` publishes are compiled from it with ast-grep's definition names intact. The entry also publishes the zod schemas (`astGrepRuleSchema` with the Taskless constraints, `upstreamAstGrepRuleSchema` without) and the `AstGrepRule`, `SerializableRule` and `Relation` types.
