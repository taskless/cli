## 1. Trap ids and acknowledgement

- [x] 1.1 Give each trap in `sg-traps.ts` a stable id and have `findSgTraps` return the notices to print and the acknowledged ones, reading `metadata.taskless.acknowledge`; report an unknown id or a malformed list as a notice; verify with new cases in `test/sg-traps.test.ts`.
- [x] 1.2 Carry `acknowledged` through `verify.ts`, `inspect.ts` and the `rule-check` output schema, always present; verify with `pnpm typecheck`.
- [x] 1.3 Add a `validate --json` case for the issue's reproduction rule, with and without the acknowledgement, confirming ast-grep accepts the `metadata` block.

## 2. Recipe and release note

- [x] 2.1 Document the ids and `metadata.taskless.acknowledge` in `create-sg-rule`'s Quirks section and bump its topic version.
- [x] 2.2 Add one `patch` changeset.

## 3. Checks and archive

- [x] 3.1 Run `pnpm typecheck`, `pnpm lint` and the CLI test suite.
- [x] 3.2 Archive the change and confirm every prior `cli-rule-validation` scenario survives.
