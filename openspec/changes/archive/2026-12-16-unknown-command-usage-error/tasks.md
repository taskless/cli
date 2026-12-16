## 1. Refusal

- [x] 1.1 Detect an unknown or missing command in `src/util/unknown-command.ts` and refuse it in `src/index.ts`
- [x] 1.2 Test the text output, the `--json` envelope, a bare command group, and the commands that must be unaffected

## 2. Spec, changeset, and verification

- [x] 2.1 Add the `patch` changeset
- [x] 2.2 Run `pnpm typecheck`, `pnpm lint`, and `pnpm test`
- [x] 2.3 Archive the change, checking every prior scenario is still in the spec
