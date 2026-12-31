## Why

The install notice, the `init` recipe and both READMEs call telemetry anonymous. Every event carries the GitHub owner name from the git remote, and a signed-in user's events are keyed to their account id. The wording should say so.

## What Changes

- The install notice, the `init` recipe and both READMEs say what identifies the user, and no longer say "anonymous".
- Wording only. What is collected, the default, and the opt-outs do not change.
- Delivery shape: **single PR**.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cli-init`: what the install notice states.
- `cli-agent`: what the `init` recipe relays.

## Impact

- `packages/cli/src/telemetry.ts`, `packages/cli/src/agent/init.md`, `README.md`, `packages/cli/README.md`, and a test.
