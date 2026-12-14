## Why

The Taskless cloud rule generator sends the ast-grep rule JSON Schema to the model twice, as a cached system block and as the `generate_rules` tool's input schema. It uses its own copy, fetched from ast-grep 0.41.0, while this CLI checks rules with ast-grep 0.51.x and states `sg-regex-needs-kind` in the schema as `if`/`then` on `$defs.SerializableRule` and `$defs.Relation`. The generator hand-ported that check too. Both copies drift: the model is taught one ast-grep's rule format and judged against another's.

The schema the CLI validates against already exists as a value (`astGrepRuleJsonSchema` in `src/schemas/ast-grep-rule.ts`), but nothing publishes it. `@taskless/cli/schemas` carries it only as an untyped record inside the `rules-verify` response.

## What Changes

- New public entry `@taskless/cli/ast-grep-rule-schema`, importable from a Worker (no `node:` imports, no filesystem, no `process` at module scope; enforced by the build like `./prompts`, `./layout` and `./schemas`). It exports:
  - `astGrepRuleJsonSchema`: upstream's schema plus the Taskless constraints, the one `validate` applies.
  - `upstreamAstGrepRuleJsonSchema`: the vendored upstream schema verbatim, for tooling that cannot read `if`/`then` (JSON-Schema-to-Zod, strict tool schemas).
  - `withTasklessConstraints(schema)`: turns the second into the first.
  - `findRegexWithoutKind(rule)`, `REGEX_NEEDS_KIND`, `REGEX_NEEDS_KIND_HINT`: the check `validate` runs for `sg-regex-needs-kind`, so a host using the upstream schema need not re-implement it.
  - `AST_GREP_VERSION`: the release both schemas come from.
- Both schema objects are deeply frozen; a tool that edits schemas in place works on a clone.
- The JSON Schema half of `src/schemas/ast-grep-rule.ts` moves to a zod-free module, so the entry does not bundle zod. The CLI's own imports are unchanged.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `cli-layout-export`: adds the published ast-grep rule schema.

## Delivery shape

**Single PR.** One module split, one entry, its tests and a changeset, well under the stacking threshold.

## Impact

- `packages/cli/src/schemas/ast-grep-rule-json.ts` (new, moved from `ast-grep-rule.ts`), `packages/cli/src/ast-grep-rule-schema/index.ts` (new entry).
- `packages/cli/package.json` `exports`, `vite.config.ts` entry and library-graph classification, `tsconfig.public.json` declaration emit.
- `packages/cli/test/ast-grep-rule-schema-export.test.ts`.
- A `patch` changeset: the package is `0.y.z`, and this adds surface nobody must react to.
