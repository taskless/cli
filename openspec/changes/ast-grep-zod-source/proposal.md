## Why

#746 published the ast-grep rule JSON Schema and, to keep zod out of that entry, split the JSON Schema half of `src/schemas/ast-grep-rule.ts` into a zod-free module. That left the rule shape with two sources inside the package: the vendored `rule.json` was the JSON Schema, and `z.fromJSONSchema` rebuilt a zod schema from it at runtime for `validate`. Zod is this package's one type system: `@taskless/cli/schemas` and every `--json` envelope are zod, and JSON Schema is rendered from zod when it is needed. The ast-grep schema should come from that same single source.

It cannot by round-tripping. Measured on zod 4.3.6: `z.toJSONSchema(z.fromJSONSchema(rule.json))` collapses ast-grep's 27 named `$defs` into `__schema0` and `__schema1`. `$defs.SerializableRule` and `$defs.Relation`, where the Taskless constraint is written, disappear. And `fromJSONSchema` yields `ZodType<unknown>`, so nothing has a static type.

## What Changes

- A generator (`scripts/ast-grep-zod-codegen.ts`) turns ast-grep's `rule.json` into a zod module, `src/generated/ast-grep-rule-zod.ts`: one schema per definition, registered under upstream's name in a registry of its own, each annotated with a generated TypeScript type so `tsc` holds the schema and its type to each other. It covers exactly the JSON Schema keywords ast-grep's schema uses and throws on any other, so an upstream that starts using a new one fails the upgrade instead of generating a weaker schema.
- The zod module is the authority. `validate` parses with it (no more `z.fromJSONSchema` at runtime). Both JSON Schemas are compiled from it with `z.toJSONSchema`, keeping upstream's definition names, and the constrained one gains the `sg-regex-needs-kind` `if`/`then` as before.
- `fetch-ast-grep-schema.ts` writes the zod module after every fetch, and `ast-grep-upgrade.yml` commits it with the vendored JSON. `pnpm --filter @taskless/cli generate:ast-grep-zod` regenerates it offline. The vendored `rule.json` stays, as the generator's input and what the fidelity test measures against; nothing in `src/` reads it.
- The zod-free `src/schemas/ast-grep-rule-json.ts` is folded back into `ast-grep-rule.ts`. `@taskless/cli/ast-grep-rule-schema` bundles zod, as `@taskless/cli/schemas` does, and adds `upstreamAstGrepRuleSchema` and `astGrepRuleSchema` (zod) and the `AstGrepRule`, `SerializableRule` and `Relation` types. Every name #746 published keeps its meaning.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-layout-export`: the published ast-grep rule schema is compiled from a zod schema, and the zod schema is published too.

## Delivery shape

**Single PR.** The generator, its output, the module that consumes it and the tests are one change; none is correct without the others.

## Impact

- New: `packages/cli/scripts/ast-grep-zod-codegen.ts`, `scripts/generate-ast-grep-zod.ts`, `src/generated/ast-grep-rule-zod.ts` (generated, about 400 lines).
- Changed: `src/schemas/ast-grep-rule.ts` (absorbs the zod-free module), `src/ast-grep-rule-schema/index.ts`, `scripts/fetch-ast-grep-schema.ts`, `scripts/artifacts.ts`, `package.json` scripts, `.github/workflows/ast-grep-upgrade.yml` (commits the zod module).
- Removed: `src/schemas/ast-grep-rule-json.ts`.
- Tests: the generated module is fresh against the vendored JSON; the compiled schema says what upstream's does, definition names included, once spelling is normalized (`type: [T, "null"]` versus zod's `anyOf`, `propertyNames: string`, safe-integer bounds); every sg rule in this repository parses the same under the generated schema and under `z.fromJSONSchema(rule.json)`.
- A `patch` changeset.
