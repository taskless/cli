## Why

`validate` reports the ast-grep authoring traps as notices (`findSgTraps`, `packages/cli/src/rules/sg-traps.ts`). They are structural: the awaited-generic callee notice fires for every TypeScript or Tsx rule that matches a callee by `regex` under `field: function` without an `await_expression` branch, whether or not the code base ever writes `await fn<T>()`. Once an author has decided a trap does not apply, nothing in the rule can record that, so every `validate` run repeats the notice. Two CLI PMF agent survey runs (a 0.13.0 nightly and 0.13.7) reported it as noise, for a member callee (`prisma.x.updateMany`) and for logger calls that are never called with type arguments (issue #713).

Narrowing the heuristic is not sound: `await api.get<Foo>()` is a member callee too, and it is the case the recipe's method workaround exists for. The author is the only one who knows, so the fix is to let the author say so.

## What Changes

- Every trap notice gets a stable id: `ellipsis-before-comma`, `comma-before-ellipsis`, `sibling-without-stopby`, `descent-without-stopby`, `awaited-generic-callee`.
- An `sg` rule acknowledges a trap by listing its id under `metadata.taskless.acknowledge` in the rule file. `metadata` is ast-grep's own free-form field, already accepted by its schema and its parser, and the rule file is the one thing `validate` reads.
- `validate` and `verify` skip a notice the rule acknowledges and still print every other notice, including other traps on the same rule.
- Under `--json`, each rule result carries an `acknowledged` array (always present, empty when nothing was acknowledged) naming each silenced notice's id and text, so an agent can see why a notice went quiet.
- An acknowledgement naming an id that is not a trap id, or a `metadata.taskless.acknowledge` that is not a list of strings, draws a notice of its own.
- `create-sg-rule` documents the acknowledgement next to the traps.

Not breaking. The bump is `patch`.

## Delivery shape

**Single PR.** The change is a few hundred lines across one module, its caller, the output schema, a recipe and their tests. Spec, implementation and the archive land together.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-rule-validation`: adds a requirement that a rule can acknowledge a trap notice by id.

## Impact

- `packages/cli/src/rules/sg-traps.ts`: trap ids, acknowledgement reading and filtering.
- `packages/cli/src/rules/verify.ts`, `src/rules/inspect.ts`, `src/schemas/rule-check.ts`: carry `acknowledged` to the JSON output.
- `packages/cli/src/agent/create-sg-rule.md`: the Quirks section documents the ids and the acknowledgement.
- Tests in `packages/cli/test/sg-traps.test.ts` and a `validate` end-to-end case.
