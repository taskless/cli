## Why

`check --json --summary` and `check --json --rule=<id>` exist so an agent can see which rules fire, and read one rule's findings, without reading every finding. Only `agent check` mentions them, and an agent that is onboarding does not necessarily read it. CLI survey feedback described an onboarding run that found `check --json` too large to read, asked for a summary or a per-rule filter it already had, and ran the bundled ast-grep binary directly to look for false positives (#771).

## What Changes

- `agent onboard` gains a step, after the rules are written and before the report: run `check --json --summary`, read the findings of each rule with a surprising count with `check --json --rule=<id>`, narrow the rule, and repeat.
- `agent create-sg-rule` and `agent create-vale-rule` name the same two commands where a finished rule is first tried on real code.
- No command changes. This is recipe text only.
- Delivery shape: **single PR**. One reviewable diff.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-onboard`: onboarding reviews what its rules find before the report.
- `cli-agent-authoring`: the local ast-grep and Vale recipes name the two commands.

## Impact

- `packages/cli/src/agent/onboard.md`, `create-sg-rule.md`, `create-vale-rule.md`, and their tests.
