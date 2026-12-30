## Why

For each rule, `report` publishes the first fixture file in name order as the example of what the rule accepts. The documented way to show a scope exclusion is a `pass/` case that holds an offending file beside a clean one, so the report can publish violating code as what passes, or an exclusion case instead of the ordinary example. Renaming fixtures was the only way out. Found through CLI survey feedback (#770).

## What Changes

- The example is always a file the rule reads, and an ordinary case is preferred over one that holds a file the rule's scope excludes.
- The draft names the case each example came from, in `tests.examples`.
- The facts file accepts `examples` on a rule, naming the case to publish on either side.
- Delivery shape: **single PR**. The whole change fits one reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-report`: a new requirement for choosing the example, and `examples` in the facts.

## Impact

- `packages/cli/src/report/examples.ts` (new), `draft.ts`, `commands/report.ts`, `schemas/report-facts.ts`, `rules/fixtures.ts`, `rules/sg-fixtures.ts`, `rules/vale/verify.ts`, the `report` recipe (topic v14), and their tests.
- The ReportV1 payload's shape is unchanged. A side whose fixtures the rule never reads now publishes no example, where it used to publish an unread file.
