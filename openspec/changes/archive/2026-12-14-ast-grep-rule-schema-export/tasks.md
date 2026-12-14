## 1. Publish the schema

- [x] 1.1 Move the JSON Schema half of `src/schemas/ast-grep-rule.ts` (the vendored import, `withTasklessConstraints`, `astGrepRuleJsonSchema`, `findRegexWithoutKind`) into a zod-free `src/schemas/ast-grep-rule-json.ts`, re-exported from the old module so CLI imports do not change; export the upstream schema alongside
- [x] 1.2 Add the `@taskless/cli/ast-grep-rule-schema` entry: `package.json` `exports`, `ENTRY_SOURCES` and `LIBRARY_ENTRIES` in `vite.config.ts`, `tsconfig.public.json`; deep-freeze both schemas; verify `pnpm build` passes the library-graph check
- [x] 1.3 Test the built entry: exact export surface, equality with the schema `validate` uses, upstream verbatim with no `if`/`then`, `withTasklessConstraints(upstream)` equals the constrained form, `AST_GREP_VERSION` matches the vendored `$comment`, frozen, `findRegexWithoutKind` paths, `.d.ts` emitted

## 2. Release and checks

- [x] 2.1 Add a `patch` changeset; run `pnpm typecheck`, `pnpm lint`, and the test suite
