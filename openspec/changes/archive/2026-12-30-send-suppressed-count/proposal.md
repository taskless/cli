## Why

The run report builds a count of the findings `taskless-ignore` comments removed, and held it back until the service accepted it. The service now does in production, and refuses the whole report over a count outside its limits.

## What Changes

- An authenticated `check` that ignored a finding sends `suppressed` in its run report.
- An id two engines share is one entry, with no `engine`.
- A count that is empty or past the service's limits is left out, and the run is still recorded.
- Delivery shape: **single PR**.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-check`: when the run report carries `suppressed`, and its shape.

## Impact

- `packages/cli/src/rules/run-report.ts`, `packages/cli/src/rules/summarize-findings.ts`, and tests.
