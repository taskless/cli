## 1. Generate the zod schema

- [x] 1.1 Add `scripts/ast-grep-zod-codegen.ts`: ast-grep's JSON Schema subset to zod, one schema per definition registered under its upstream name, a generated TypeScript type annotating each, declarations ordered so direct reads come first and references inside object properties become getters; throw on any keyword outside the subset
- [x] 1.2 Write `src/generated/ast-grep-rule-zod.ts` from `fetch-ast-grep-schema.ts` after every fetch and from a new offline `generate:ast-grep-zod`, formatted as prettier would; commit it from `ast-grep-upgrade.yml`

## 2. Make zod the source

- [x] 2.1 Fold `src/schemas/ast-grep-rule-json.ts` back into `ast-grep-rule.ts`; parse with the generated schema instead of `z.fromJSONSchema`; compile both JSON Schemas with `z.toJSONSchema`
- [x] 2.2 Publish `upstreamAstGrepRuleSchema`, `astGrepRuleSchema` and the `AstGrepRule`, `SerializableRule`, `Relation` types from `@taskless/cli/ast-grep-rule-schema`

## 3. Fidelity and release

- [x] 3.1 Test: the generated module is fresh; the compiled schema equals upstream's once spelling is normalized, definition names included; every sg rule in the repository parses alike under both; the built entry's surface and zod exports
- [x] 3.2 Add a `patch` changeset; run `pnpm typecheck`, `pnpm lint` and the test suite
