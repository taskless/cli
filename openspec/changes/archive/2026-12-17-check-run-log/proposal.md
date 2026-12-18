## Why

An organization cannot see what its rules catch: `check` runs in CI and on developers' machines, and its counts reach only anonymous telemetry, which an organization cannot read and its members can turn off. The service now records runs per organization (`POST /cli/api/v2/runs`, taskless/taskless#772).

## What Changes

- After every authenticated `check` whose scan ran, the CLI posts one run report: the `check --json` `summary`, the rule count `cli_check_completed` carries, the exit code and duration, the commit and branch, CI detection, and whether `--diff` or `--rule` narrowed the run. Counts only.
- It is not telemetry: the telemetry opt-outs do not stop it. Logged out, or with `--local`, nothing is sent.
- Best-effort: bounded to a few seconds, one retry with the same `runId` for a transient failure, never printing or changing the exit code.
- Delivery shape: **single PR**. One small reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-check`: adds the run report.

## Impact

- `packages/cli/src/rules/run-report.ts` (new), `packages/cli/src/api/v2.ts` (`reportRun`, and a `signal` on `whoami`), `packages/cli/src/auth/org.ts`, `packages/cli/src/commands/check.ts`, both READMEs, and tests.
