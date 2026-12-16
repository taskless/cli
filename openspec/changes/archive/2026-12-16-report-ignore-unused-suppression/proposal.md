## Why

`taskless report` drops every problem count when the scan returns one `unused-suppression` result. ast-grep emits that hint itself for any `ast-grep-ignore` directive that suppresses nothing, including one naming a rule Taskless does not run, so any repository with its own ast-grep setup publishes a report with no counts. The publish summary then leaves the line out, so nobody is told.

## What Changes

- The count skips ast-grep's own `unused-suppression` hints. Every other result naming an unknown rule id still omits every count, because that guard catches a rule whose body `id:` differs from its directory.
- The publish summary states that problems were not counted, and why when the CLI knows, instead of omitting the line.
- Delivery shape: **single PR**. The whole change is one small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-report`: the measurement requirement excludes the hints, and the summary requirement covers a report without counts.

## Impact

- `packages/cli/src/report/findings.ts`, `packages/cli/src/report/summary.ts`, `packages/cli/src/commands/report.ts`, `packages/cli/src/agent/report.md` (topic v13), and their tests.
- `taskless check` still prints the hints, and the report payload's shape is unchanged.
